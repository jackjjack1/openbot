import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AgentEvent, ConversationPage } from "@openbot/contracts/ipc";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { Effect } from "effect";
import type { RemoteRequestFn } from "../src/main/remote-server-client";
import { RemoteEventRefresh } from "../src/main/remote-server-event-refresh";
import { RemoteWorkflowError } from "../src/main/remote-service-effects";

const OUT = resolve(import.meta.dirname, "../.openbot-build/remote-chat-refresh-retry-e2e");
const SERVER_ID = "joined-server";
const AGENT_ID = "agent-1";
const PAGE_PATH = TEAM_API_ROUTES.agent.conversationPage(AGENT_ID);

type HostAnswer =
  | { kind: "timeout" }
  | { kind: "timeout-after-note"; note: number }
  | { kind: "page"; revision: number };

interface ScenarioResult {
  reads: number;
  pages: number[];
  elapsedMs: number;
}

function hostPage(revision: number): ConversationPage & { references: Record<string, never> } {
  return {
    agentId: AGENT_ID,
    threadId: "thread-1",
    activeTurnId: null,
    revision,
    messages: [],
    references: {},
    pageInfo: { hasOlder: false, olderCursor: null },
  };
}

async function runScenario(
  answers: readonly HostAnswer[],
  options: {
    removeServerAfterReads?: number;
    syncedAfterReads?: number;
    noteAfterFirstRead?: number;
    noteAfterEachOfFirstReads?: number;
  } = {},
): Promise<ScenarioResult> {
  let reads = 0;
  const pages: number[] = [];
  const request: RemoteRequestFn = (_serverId, path, decoder) => {
    assert.ok(path.startsWith(PAGE_PATH), `Unexpected host read: ${path}`);
    const answer = answers[Math.min(reads, answers.length - 1)];
    reads += 1;
    assert.ok(answer, "The scenario has no host answer.");
    const timeout = Effect.fail(new RemoteWorkflowError({ cause: new Error("The host did not answer in time.") }));
    if (answer.kind === "timeout") return timeout;
    if (answer.kind === "timeout-after-note")
      return Effect.andThen(
        refresh.forward(SERVER_ID, { type: "conversation-invalidated", agentId: AGENT_ID, revision: answer.note }),
        timeout,
      );
    return Effect.try({
      try: () => decoder(hostPage(answer.revision)),
      catch: (cause) => new RemoteWorkflowError({ cause }),
    });
  };
  const refresh: RemoteEventRefresh = new RemoteEventRefresh({
    request: (serverId, path, decoder, init) => {
      const answer = request(serverId, path, decoder, init);
      const burst = options.noteAfterEachOfFirstReads;
      const note =
        burst !== undefined && reads <= burst ? 7 + reads : reads === 1 ? options.noteAfterFirstRead : undefined;
      if (note !== undefined)
        setTimeout(() => {
          void Effect.runPromise(
            refresh.forward(SERVER_ID, { type: "conversation-invalidated", agentId: AGENT_ID, revision: note }),
          );
        });
      return answer;
    },
    hasServer: () => options.removeServerAfterReads === undefined || reads < options.removeServerAfterReads,
    hasSyncedConversation: () => options.syncedAfterReads !== undefined && reads >= options.syncedAfterReads,
    emit: (_serverId: string, event: AgentEvent) => {
      if (event.type === "conversation-page") pages.push(event.page.revision);
    },
  });
  const startedAt = performance.now();
  await Effect.runPromise(
    refresh.forward(SERVER_ID, { type: "conversation-invalidated", agentId: AGENT_ID, revision: 7 }),
  );
  return { reads, pages, elapsedMs: Math.round(performance.now() - startedAt) };
}

const report: { steps: { name: string; passed: boolean; result?: ScenarioResult; error?: string }[] } = {
  steps: [],
};

async function step(name: string, run: () => Promise<ScenarioResult>, check: (result: ScenarioResult) => void) {
  try {
    const result = await run();
    check(result);
    report.steps.push({ name, passed: true, result });
    process.stdout.write(`PASS ${name} ${JSON.stringify(result)}\n`);
  } catch (error) {
    report.steps.push({ name, passed: false, error: error instanceof Error ? error.message : String(error) });
    process.stderr.write(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

await step(
  "a timed-out chat read is read again and the chat gets the page",
  () => runScenario([{ kind: "timeout" }, { kind: "page", revision: 7 }]),
  (result) => {
    assert.equal(result.reads, 2);
    assert.deepEqual(result.pages, [7]);
  },
);

await step(
  "a page behind the changed revision is read again",
  () =>
    runScenario([
      { kind: "page", revision: 6 },
      { kind: "page", revision: 7 },
    ]),
  (result) => {
    assert.equal(result.reads, 2);
    assert.deepEqual(result.pages, [7]);
  },
);

await step(
  "a host that never answers gets a limited number of reads",
  () => runScenario([{ kind: "timeout" }]),
  (result) => {
    assert.equal(result.reads, 4);
    assert.deepEqual(result.pages, []);
  },
);

await step(
  "a removed server gets no more reads",
  () => runScenario([{ kind: "timeout" }], { removeServerAfterReads: 1 }),
  (result) => {
    assert.equal(result.reads, 1);
    assert.deepEqual(result.pages, []);
  },
);

await step(
  "a new chat change ends the wait before the next read",
  () => runScenario([{ kind: "timeout" }, { kind: "page", revision: 8 }], { noteAfterFirstRead: 8 }),
  (result) => {
    assert.equal(result.reads, 2);
    assert.deepEqual(result.pages, [8]);
    assert.ok(result.elapsedMs < 900, `The second read waited ${result.elapsedMs} ms.`);
  },
);

await step(
  "a chat that sync keeps current gets no more reads",
  () => runScenario([{ kind: "timeout" }], { syncedAfterReads: 1 }),
  (result) => {
    assert.equal(result.reads, 1);
    assert.deepEqual(result.pages, []);
  },
);

await step(
  "chat changes during an outage do not use up the retries",
  () =>
    runScenario(
      [
        { kind: "timeout" },
        { kind: "timeout" },
        { kind: "timeout" },
        { kind: "timeout" },
        { kind: "timeout" },
        { kind: "page", revision: 11 },
      ],
      { noteAfterEachOfFirstReads: 4 },
    ),
  (result) => {
    assert.equal(result.reads, 6);
    assert.deepEqual(result.pages, [11]);
  },
);

await step(
  "a chat change during a slow read starts the retries again",
  () =>
    runScenario([
      { kind: "timeout" },
      { kind: "timeout" },
      { kind: "timeout" },
      { kind: "timeout-after-note", note: 8 },
      { kind: "timeout" },
      { kind: "page", revision: 8 },
    ]),
  (result) => {
    assert.equal(result.reads, 6);
    assert.deepEqual(result.pages, [8]);
  },
);

mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`Report: ${resolve(OUT, "report.json")}\n`);
if (report.steps.some((entry) => !entry.passed)) process.exit(1);
