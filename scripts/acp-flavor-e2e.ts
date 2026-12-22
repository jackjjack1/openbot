import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { AcpAgentClient } from "../src/backend/acp-client";
import { type AcpFlavor, customAgentFlavor, HERMES_ACP_FLAVOR } from "../src/backend/acp-flavor";
import { isMissingProviderSessionError } from "../src/backend/agent/thread-items";
import type { AgentClient } from "../src/backend/agent-client";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { type AppServerNotification, getRecord, getString } from "../src/backend/protocol";
import { requireProviderDriver } from "../src/backend/provider-drivers";
import { CustomAgentStore } from "../src/main/custom-agent-store";
import { installFakeAgent, readJsonl, runTurn, startThread, stopClients, xorCipher } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/acp-flavor-e2e");

const COMMANDS = ["omp", "other-agent"] as const;
type Command = (typeof COMMANDS)[number];
type Outcome = "replaced" | "kept" | "restored";
type Expected = readonly [Outcome, number];
const BOTH_REPLACED: Readonly<Record<Command, Expected>> = { omp: ["replaced", 1], "other-agent": ["replaced", 1] };
const BOTH_KEPT: Readonly<Record<Command, Expected>> = { omp: ["kept", 1], "other-agent": ["kept", 1] };
const CUSTOM_AGENT_ONLY: Readonly<Record<Command, Expected>> = { omp: ["kept", 1], "other-agent": ["replaced", 1] };
const REFUSED_TWICE: Readonly<Record<Command, Expected>> = { omp: ["kept", 1], "other-agent": ["replaced", 2] };
const LOAD_ERRORS = [
  ["unsupported", BOTH_REPLACED],
  ["unsupported-other", BOTH_KEPT],
  ["not-found", BOTH_REPLACED],
  ["session-not-found", BOTH_REPLACED],
  ["session-not-found-other", BOTH_KEPT],
  ["internal", BOTH_KEPT],
  ["model-refused", REFUSED_TWICE],
  ["model-refused-once", { omp: ["kept", 1], "other-agent": ["restored", 2] }],
  ["model-refused-then-not-found", { omp: ["kept", 1], "other-agent": ["replaced", 2] }],
  ["model-refused-sign-in", BOTH_KEPT],
  ["model-refused-unavailable", BOTH_KEPT],
  ["model-refused-usage-limit", BOTH_KEPT],
  ["model-refused-locked", BOTH_KEPT],
  ["model-refused-disk", BOTH_KEPT],
  ["model-refused-mcp", BOTH_KEPT],
  ["session-refused-locked", BOTH_KEPT],
  ["model-refused-disk-full", BOTH_KEPT],
  ["model-refused-mcp-connect", BOTH_KEPT],
  ["model-refused-tagged", REFUSED_TWICE],
  ["model-refused-because", BOTH_KEPT],
  ["model-refused-parenthesis", BOTH_KEPT],
  ["model-refused-in-message", REFUSED_TWICE],
  ["model-refused-alias", REFUSED_TWICE],
  ["model-list-failed", BOTH_KEPT],
  ["damaged-store", BOTH_REPLACED],
  ["unreadable-store", BOTH_REPLACED],
  ["other-31002", BOTH_KEPT],
  ["invalid-id", CUSTOM_AGENT_ONLY],
  ["invalid-id-other", BOTH_KEPT],
  ["unknown-id", CUSTOM_AGENT_ONLY],
  ["unknown-id-other", BOTH_KEPT],
] as const satisfies readonly (readonly [string, Readonly<Record<Command, Expected>>])[];
type LoadError = (typeof LOAD_ERRORS)[number][0];

interface CaseResult {
  command: (typeof COMMANDS)[number];
  loadError: LoadError;
  loads: number;
  outcome: Outcome;
  diagnostics: string[];
}

const HERMES_FLAVORS: readonly { name: string; provider: "hermes" | "acp"; flavor: AcpFlavor }[] = [
  { name: "built-in", provider: "hermes", flavor: HERMES_ACP_FLAVOR },
  { name: "custom", provider: "acp", flavor: customAgentFlavor("hermes") },
];
const HERMES_LABEL = "Hermes";
const NO_ANSWER = sourceText("error.provider.acpNoAnswer", { provider: HERMES_LABEL });
const PARTIAL_WITH_NOTICE =
  "The release notes\n\n⚠️ No reply: scripted didn't produce a reply this time, even after retries. Send `continue` to try again, or switch models with /model.";
const HERMES_TURNS = [
  { prompt: "NOTICE", answerOptional: false, status: "failed", reply: "", error: NO_ANSWER },
  { prompt: "GERMAN", answerOptional: false, status: "failed", reply: "", error: NO_ANSWER },
  { prompt: "PREFIXLESS", answerOptional: false, status: "failed", reply: "", error: NO_ANSWER },
  { prompt: "TOOL NOTICE", answerOptional: false, status: "failed", reply: "", error: NO_ANSWER },
  { prompt: "TOOL NOTICE", answerOptional: true, status: "completed", reply: "", error: null },
  { prompt: "TOOL ANSWER", answerOptional: false, status: "completed", reply: "Done.", error: null },
  { prompt: "PARTIAL", answerOptional: false, status: "completed", reply: PARTIAL_WITH_NOTICE, error: null },
] as const;

const HERMES_FAILURES = [
  ["context_overflow", "context_too_long"],
  ["model_not_found", "model_not_found"],
  ["model_entitlement", "permission"],
  ["content_policy_blocked", "content_blocked"],
  ["guardrail_blocked", "content_blocked"],
  ["data_policy_denied", "permission"],
  ["ssl_cert_verification", "network"],
  ["image_too_large", "attachment_too_large"],
  ["image_corrupt", "attachment_type_unsupported"],
  ["format_error", "invalid_request"],
  ["rate_limit", "rate_limit"],
  ["upstream_rate_limit", "rate_limit"],
  ["billing", "billing"],
  ["auth", "authentication"],
  ["server_error", "provider_unavailable"],
  ["timeout", "timeout"],
  ["incomplete_response", "empty_answer"],
  ["truncated", "turn_limit"],
  ["THROTTLED", "rate_limit"],
  ["TIMED", "timeout"],
  ["FILTERED", "content_blocked"],
  ["LARGE", "context_too_long"],
  ["PARTIAL_FAILURE", "provider_unavailable"],
  ["PLAN", "usage_limit"],
  ["SECRET", "permission"],
  ["PRIOR", "provider_internal_error"],
  ["__proto__", "provider_internal_error"],
  ["unknown", "provider_internal_error"],
] as const;

const HERMES_REPLY_CASES = [
  ["DENIED", "permission"],
  ["LIMIT", "rate_limit"],
  ["BILLING", "billing"],
  ["BUSY", "provider_unavailable"],
  ["QUOTED", null],
  ["FOLLOWUP", null],
  ["WITH_USAGE", null],
  ["OTHER", null],
] as const;

const BLOCK_ANSWER = "The answer is 42.";
const HERMES_REASONING_BLOCK_CASES = [
  ["STREAMED", BLOCK_ANSWER, []],
  ["SINGLE", BLOCK_ANSWER, []],
  ["UNSTREAMED", BLOCK_ANSWER, []],
  ["QUOTE", BLOCK_ANSWER, []],
  ["SUBTEXT", BLOCK_ANSWER, []],
  ["THOUGHT", BLOCK_ANSWER, ["weigh it"]],
  ["NEW_TEXT", "Checked.\n\nSomething else.", []],
  ["NOT_BLOCK", "💭 **Idea:** cache the result.\n\nThen reuse it.", []],
  ["INDENTED", "    bun install", []],
  ["BLOCK_INDENTED", "    bun install", []],
] as const;

interface HermesBlockCase {
  flavor: string;
  prompt: string;
  status: string | null;
  error: string | null;
  answers: string[];
  thoughts: string[];
}

async function runItemsTurn(client: AgentClient, threadId: string, text: string): Promise<HermesBlockCase> {
  const items: { phase: string | null; text: string }[] = [];
  const listener = (notification: AppServerNotification) => {
    if (notification.method !== "item/completed" || getString(notification.params, "threadId") !== threadId) return;
    const item = getRecord(notification.params, "item");
    items.push({ phase: getString(item, "phase"), text: getString(item, "text") ?? "" });
  };
  client.on("notification", listener);
  try {
    const result = await runTurn(client, threadId, { text, timeoutMs: 10_000 });
    return {
      flavor: "",
      prompt: text,
      status: result.status,
      error: result.error,
      answers: items.filter((item) => item.phase === "final_answer").map((item) => item.text),
      thoughts: items.filter((item) => item.phase === "commentary").map((item) => item.text),
    };
  } finally {
    client.off("notification", listener);
  }
}

interface HermesCase {
  flavor: string;
  prompt: string;
  answerOptional: boolean;
  status: string | null;
  reply: string;
  error: string | null;
}

interface Report {
  passed: boolean;
  cases: CaseResult[];
  hermesEmptyReply: HermesCase[];
  hermesFailures: { flavor: string; reason: string; cause: string | null }[];
  hermesReasoningBlocks: HermesBlockCase[];
}

const root = await mkdtemp(join(tmpdir(), "openbot-acp-flavor-e2e-"));
const report: Report = {
  passed: false,
  cases: [],
  hermesEmptyReply: [],
  hermesFailures: [],
  hermesReasoningBlocks: [],
};
const clients: AgentClient[] = [];

try {
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const stores: CustomAgentStore[] = [];
  const agents: {
    id: string;
    command: (typeof COMMANDS)[number];
    loadError: LoadError;
    outcome: Outcome;
    loads: number;
    log: string;
  }[] = [];
  for (const command of COMMANDS) {
    const executable = join(root, "bin", command);
    await installFakeAgent(executable, "session-errors");
    for (const [loadError, expected] of LOAD_ERRORS) {
      const [outcome, loads] = expected[command];
      const store = new CustomAgentStore({
        path: join(root, `${command}-${loadError}-agents.json`),
        cipher: xorCipher,
      });
      await runCauseEffect(store.load());
      stores.push(store);
      const agent = {
        id: `${command}-${loadError}`,
        command,
        loadError,
        outcome,
        loads,
        log: join(root, `${command}-${loadError}.jsonl`),
      };
      agents.push(agent);
      await runCauseEffect(
        store.save({
          id: agent.id,
          name: agent.id,
          command: executable,
          args: ["acp"],
          env: [
            { name: "FAKE_LOAD_ERROR", value: loadError },
            { name: "FAKE_LOG", value: agent.log },
          ],
          usagePrompt: null,
        }),
      );
    }
  }

  const driver = requireProviderDriver("acp");
  const context = {
    apiKey: () => null,
    customProviders: () => [],
    mcpServers: () => [],
    customAgents: () => stores.flatMap((store) => store.configs()),
  };
  const cli = await runCauseEffect(driver.resolveCli());
  const open = () => {
    const client = driver.createClient(cli, 20_000, context, undefined);
    clients.push(client);
    client.start();
    return client;
  };

  let client = open();
  const threads = new Map<string, string>();
  for (const agent of agents) {
    threads.set(agent.id, await startThread(client, { model: `${agent.id}/default`, cwd: workspace }));
  }
  await runCauseEffect(client.stop());
  client = open();
  const diagnostics: string[] = [];
  client.on("diagnostic", (message) => diagnostics.push(message));
  for (const agent of agents) {
    const threadId = threads.get(agent.id);
    const before = diagnostics.length;
    const resumed = await runCauseEffect(
      client.request("thread/resume", { threadId, model: `${agent.id}/default`, cwd: workspace }, (v) => v),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    const requests = await readJsonl<{ method: string }>(agent.log);
    const result: CaseResult = {
      command: agent.command,
      loadError: agent.loadError,
      loads: requests.filter((request) => request.method === "session/load").length,
      outcome: resumed === null ? "restored" : isMissingProviderSessionError(resumed, "acp") ? "replaced" : "kept",
      diagnostics: diagnostics.slice(before),
    };
    report.cases.push(result);
    assert.ok(resumed === null || resumed instanceof Error, `${agent.id}: thread/resume works or fails with an error.`);
    assert.equal(result.loads, agent.loads, `${agent.id}: the new process loads the saved session ${agent.loads}x.`);
    assert.equal(result.outcome, agent.outcome, `${agent.id}: the ${agent.loadError} error.`);
    if (agent.outcome !== "kept") {
      assert.deepEqual(result.diagnostics, [], `${agent.id}: a recovered load reports no diagnostic.`);
    }
  }

  const hermes = join(root, "hermes", "bin", "hermes");
  await installFakeAgent(hermes, "hermes-empty-reply", { FAKE_LOG: join(root, "hermes.jsonl") });
  for (const entry of HERMES_FLAVORS) {
    const hermesClient = new AcpAgentClient({ executable: hermes, version: "0.23.3", source: "managed" }, 20_000, {
      provider: entry.provider,
      flavor: entry.flavor,
      argv: ["acp"],
      env: {},
      label: HERMES_LABEL,
      signInMessage: "Sign in to the fake Hermes.",
      redactValues: () => ["test-secret-value"],
    });
    clients.push(hermesClient);
    hermesClient.start();
    const threadId = await startThread(hermesClient, { cwd: workspace });
    for (const turn of HERMES_TURNS) {
      const result = await runTurn(hermesClient, threadId, {
        text: turn.prompt,
        answerOptional: turn.answerOptional,
        timeoutMs: 30_000,
      });
      report.hermesEmptyReply.push({
        flavor: entry.name,
        prompt: turn.prompt,
        answerOptional: turn.answerOptional,
        ...result,
      });
      const name = `${entry.name} Hermes, ${turn.prompt}${turn.answerOptional ? ", answer optional" : ""}`;
      assert.equal(result.status, turn.status, `${name}: the turn status.`);
      assert.equal(result.reply, turn.reply, `${name}: the Hermes empty-reply notice is not the agent's reply.`);
      assert.equal(result.error, turn.error, `${name}: the turn error.`);
    }
    let cause: string | null = null;
    hermesClient.on("notification", (n) => {
      if (n.method === "error") cause = getString(n.params, "causeCode");
    });
    for (const [reason, expected] of HERMES_FAILURES) {
      cause = null;
      const result = await runTurn(hermesClient, threadId, { text: `FAIL:${reason}`, timeoutMs: 10_000 });
      report.hermesFailures.push({ flavor: entry.name, reason, cause });
      assert.equal(result.status, "failed", reason);
      assert.equal(cause, expected, `${entry.name} ${reason}: ${result.error}`);
      assert.ok(result.error);
      assert.doesNotMatch(result.error, /test-secret-value|admitted_turn_failed|__proto__/u);
      if (expected === "provider_internal_error")
        assert.equal(result.error, sourceText("error.provider.hermesTurnFailed"));
      else assert.notEqual(result.error, sourceText("error.provider.hermesTurnFailed"));
      if (reason === "SECRET") assert.match(result.error, /HTTP 403 \[redacted\]/u);
      if (reason === "PARTIAL_FAILURE") assert.match(result.reply, /^I checked one service\./u);
    }
    for (const [reason, expected] of HERMES_REPLY_CASES) {
      cause = null;
      const result = await runTurn(hermesClient, threadId, {
        text: `LEGACY:${reason}`,
        answerOptional: reason === "LIMIT",
        timeoutMs: 10_000,
      });
      report.hermesFailures.push({ flavor: entry.name, reason: `LEGACY:${reason}`, cause });
      assert.equal(result.status, expected ? "failed" : "completed", reason);
      assert.equal(cause, expected, reason);
      if (!expected) {
        assert.match(result.reply, /Provider said: HTTP 403/u);
        assert.equal(result.error, null);
      } else {
        assert.equal(result.reply, "", reason);
        assert.match(result.error ?? "", /HTTP [45]\d\d/u);
        assert.doesNotMatch(result.error ?? "", /test-secret-value/u);
        if (reason === "BUSY") assert.match(result.error ?? "", /\[redacted\]/u);
      }
    }
    for (const [prompt, answer, thoughts] of HERMES_REASONING_BLOCK_CASES) {
      const result = { ...(await runItemsTurn(hermesClient, threadId, `BLOCK:${prompt}`)), flavor: entry.name };
      report.hermesReasoningBlocks.push(result);
      const name = `${entry.name} Hermes, reasoning block ${prompt}`;
      assert.equal(result.status, "completed", `${name}: the turn status.`);
      assert.deepEqual(result.answers, [answer], `${name}: the reply holds only the answer.`);
      assert.deepEqual(result.thoughts, thoughts, `${name}: the thinking stays a separate step.`);
    }
    const notice = { ...(await runItemsTurn(hermesClient, threadId, "BLOCK:NOTICE")), flavor: entry.name };
    report.hermesReasoningBlocks.push(notice);
    assert.equal(notice.status, "failed", `${entry.name} Hermes, empty-reply notice after a reasoning block.`);
    assert.equal(notice.error, NO_ANSWER, `${entry.name} Hermes, empty-reply notice after a reasoning block.`);
    assert.deepEqual(notice.answers, [], `${entry.name} Hermes, the notice is not the agent's reply.`);
    const recovery = await runTurn(hermesClient, threadId, { text: "ANSWER", timeoutMs: 10_000 });
    assert.deepEqual(recovery, { status: "completed", reply: "Done.", error: null });
    cause = null;
    const lost = await runTurn(hermesClient, threadId, { text: "FAIL:GATEWAY", timeoutMs: 10_000 });
    assert.equal(lost.error, sourceText("error.provider.hermesConnectionLost"));
    assert.equal(cause, "network");
  }

  report.passed = true;
} finally {
  await stopClients(clients);
  await rm(root, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
