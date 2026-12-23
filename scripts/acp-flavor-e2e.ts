import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, PLAN_CONTINUATION_ITEM_TYPE, TURN_FAILURE_NOTICE_ITEM_TYPE } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { AcpAgentClient } from "../src/backend/acp-client";
import { type AcpFlavor, customAgentFlavor, HERMES_ACP_FLAVOR } from "../src/backend/acp-flavor";
import { isMissingProviderSessionError } from "../src/backend/agent/thread-items";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import type { AgentClient } from "../src/backend/agent-client";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { type AppServerNotification, getRecord, getString } from "../src/backend/protocol";
import { requireProviderDriver } from "../src/backend/provider-drivers";
import { CustomAgentStore } from "../src/main/custom-agent-store";
import {
  installFakeAgent,
  readJsonl,
  runTurn,
  startThread,
  stopClients,
  waitForProvider,
  xorCipher,
} from "./provider-fakes/host";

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
  ["damaged-store-bare", CUSTOM_AGENT_ONLY],
  ["internal-classified", BOTH_KEPT],
  ["unreadable-store", BOTH_REPLACED],
  ["other-31002", BOTH_KEPT],
  ["invalid-id", CUSTOM_AGENT_ONLY],
  ["invalid-id-other", BOTH_KEPT],
  ["unknown-id", CUSTOM_AGENT_ONLY],
  ["unknown-id-other", BOTH_KEPT],
] as const satisfies readonly (readonly [string, Readonly<Record<Command, Expected>>])[];
type LoadError = (typeof LOAD_ERRORS)[number][0];

const BUDGET_NOTICE =
  "No response was returned because static system messages and tool definitions exceed this model's context budget.";
const CHECK_NOTICE =
  "That content did not pass our automated check. Try asking again - a small rephrase usually helps.";
const NO_WORK_FLAVORS = ["hermes", "copilot", "other-agent"] as const;
const RESENT_NOTICE = "BUDGET_RESENT";
const NO_WORK_CASES = [
  ["BUDGET", "context_too_long", BUDGET_NOTICE],
  ["CHECK", "content_blocked", CHECK_NOTICE],
  ["CHECK_USAGE", "content_blocked", CHECK_NOTICE],
  ["BUDGET_QUOTED", null, null],
  ["TEXT_ONLY", null, null],
] as const;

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

interface RelayPlanContinuation {
  status: string | null;
  prompts: number;
  errors: string[];
  notes: string[];
  unansweredErrors: string[];
}

interface Report {
  passed: boolean;
  cases: CaseResult[];
  hermesEmptyReply: HermesCase[];
  hermesFailures: { flavor: string; reason: string; cause: string | null }[];
  noWorkNotices: { flavor: string; reply: string; status: string | null; cause: string | null; error: string | null }[];
  hermesReasoningBlocks: HermesBlockCase[];
  relayPlanContinuation: RelayPlanContinuation | null;
  cursorPlanContinuation: RelayPlanContinuation | null;
}

const RELAY_AGENT_ID = "relay-agent";
const RELAY_MODEL = `${RELAY_AGENT_ID}/relay`;
const RELAY_REQUEST = "DISPATCH the report job";
const UNANSWERED_REQUEST = "Stay silent";
const CURSOR_VERSION = "2026.12.02-5c6ebdc";
const SETTLED = ["completed", "failed", "interrupted", "cancelled"];

const unusedBrowserCall = () => Effect.die(new Error("Not used by this check."));
const noBrowser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unusedBrowserCall,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unusedBrowserCall,
  resolveUploadTarget: unusedBrowserCall,
  handleDynamicTool: unusedBrowserCall,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};

async function runRelayPlanContinuation(
  parent: string,
  provider: "acp" | "cursor",
  model: string,
): Promise<RelayPlanContinuation> {
  const root = join(parent, `${provider}-relay`);
  const executable = join(root, "bin", "relay");
  const log = join(root, "relay.jsonl");
  const userData = join(root, "user-data");
  await installFakeAgent(executable, "acp-plan-relay", { FAKE_LOG: log, FAKE_VERSION: CURSOR_VERSION });
  process.env.OPENBOT_CURSOR_PATH = executable;
  process.env.CURSOR_DATA_DIR = join(root, "cursor-data");
  const customAgents = new CustomAgentStore({ path: join(root, "agents.json"), cipher: xorCipher });
  await runCauseEffect(customAgents.load());
  await runCauseEffect(
    customAgents.save({ id: RELAY_AGENT_ID, name: "Relay", command: executable, args: [], env: [], usagePrompt: null }),
  );
  const database = new OpenBotDatabase(userData);
  const store = new AgentStore(userData, join(root, "home"), database);
  const agents = new AgentService({
    store,
    mailbox: new MailboxStore(userData, store.sharedRoot, store.database),
    browser: noBrowser,
    preferredProvider: provider,
    offProviders: AGENT_PROVIDERS.filter((other) => other !== provider),
    credentials: {
      apiKey: () => null,
      customProviders: () => [],
      mcpServers: () => [],
      customAgents: () => customAgents.configs(),
    },
    cacheExpiryCompaction: () => false,
  });
  const errors: string[] = [];
  agents.on("event", (event) => {
    if (event.type === "error") errors.push(event.message);
  });
  const idle = (agentId: string) =>
    !agents
      .listQueue(agentId)
      .deliveries.some((delivery) => ["queued", "starting", "running"].includes(delivery.status));
  const prompts = async () =>
    (await readJsonl<{ method: string; text?: string }>(log)).filter((entry) => entry.method === "session/prompt");
  try {
    await runCauseEffect(agents.initialize());
    const agent = await runCauseEffect(
      agents.createAgent({
        name: "Relay",
        description: "Sends work to a webhook.",
        avatarSeed: "relay",
        avatarHue: null,
        initialMessage: "ANSWER the first message",
        provider,
        model,
      }),
    );
    await waitForProvider(
      "the first relay turn to end",
      () => idle(agent.id) && agents.listQueue(agent.id).deliveries.length,
    );
    const threadId = store.list().find((item) => item.id === agent.id)?.threadId;
    if (!threadId) throw new Error("The relay agent has no chat thread.");
    const promptsBefore = (await prompts()).length;
    const errorsBefore = errors.length;
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: RELAY_REQUEST }));
    const settle = (text: string) =>
      waitForProvider(`the request "${text}" to settle`, () => {
        const found = agents.listQueue(agent.id).deliveries.find((item) => item.text === text);
        return found && SETTLED.includes(found.status) && idle(agent.id) ? found : null;
      });
    const delivery = await settle(RELAY_REQUEST);
    const shown = database.readConversationPage(agent.id, threadId, { type: "latest" }, 200).messages;
    const turnStart = shown.findLastIndex((message) => message.author === "user" && message.text === RELAY_REQUEST);
    const promptCount = (await prompts()).length - promptsBefore;
    const errorsAfterPlan = errors.length;
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: UNANSWERED_REQUEST }));
    await settle(UNANSWERED_REQUEST);
    return {
      status: delivery.status,
      prompts: promptCount,
      errors: errors.slice(errorsBefore, errorsAfterPlan),
      unansweredErrors: errors.slice(errorsAfterPlan),
      notes: shown
        .slice(turnStart + 1)
        .filter(
          (message) =>
            message.itemType === PLAN_CONTINUATION_ITEM_TYPE || message.itemType === TURN_FAILURE_NOTICE_ITEM_TYPE,
        )
        .map((message) => message.text),
    };
  } finally {
    await runCauseEffect(agents.stop()).catch(() => {});
    database.close();
  }
}

const root = await mkdtemp(join(tmpdir(), "openbot-acp-flavor-e2e-"));
const report: Report = {
  passed: false,
  cases: [],
  hermesEmptyReply: [],
  hermesFailures: [],
  hermesReasoningBlocks: [],
  noWorkNotices: [],
  relayPlanContinuation: null,
  cursorPlanContinuation: null,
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

  for (const flavor of NO_WORK_FLAVORS) {
    const client = new AcpAgentClient({ executable: hermes, version: "0.23.3", source: "managed" }, 20_000, {
      provider: "acp",
      flavor: customAgentFlavor(flavor),
      argv: ["acp"],
      env: {},
      label: "Custom agent",
      signInMessage: "Sign in to the fake agent.",
      redactValues: () => ["test-secret-value"],
    });
    clients.push(client);
    client.start();
    const threadId = await startThread(client, { cwd: workspace });
    let cause: string | null = null;
    client.on("notification", (n) => {
      if (n.method === "error") cause = getString(n.params, "causeCode");
    });
    if (flavor === "hermes") {
      cause = null;
      const resent = await runTurn(client, threadId, { text: `NOWORK:${RESENT_NOTICE}`, timeoutMs: 10_000 });
      report.noWorkNotices.push({ flavor, reply: RESENT_NOTICE, status: resent.status, cause, error: resent.error });
      assert.equal(resent.status, "failed", "custom hermes: a notice that is streamed and then sent again fails.");
      assert.equal(cause, "context_too_long", "custom hermes: the cause of the resent notice.");
      assert.equal(resent.error, BUDGET_NOTICE, "custom hermes: the resent notice is the turn error once.");
    }
    for (const [reply, expectedCause, expectedError] of NO_WORK_CASES) {
      cause = null;
      const result = await runTurn(client, threadId, { text: `NOWORK:${reply}`, timeoutMs: 10_000 });
      report.noWorkNotices.push({ flavor, reply, status: result.status, cause, error: result.error });
      const name = `custom ${flavor}, ${reply}`;
      assert.equal(result.status, expectedCause ? "failed" : "completed", `${name}: the turn status.`);
      assert.equal(cause, expectedCause, `${name}: the failure cause.`);
      assert.equal(result.error, expectedError, `${name}: the turn error is the provider notice.`);
      if (expectedCause) assert.equal(result.reply, "", `${name}: the notice is not the agent's reply.`);
      else assert.ok(result.reply.length > 0, `${name}: the answer stays the agent's reply.`);
    }
  }

  report.relayPlanContinuation = await runRelayPlanContinuation(root, "acp", RELAY_MODEL);
  report.cursorPlanContinuation = await runRelayPlanContinuation(root, "cursor", "relay");
  for (const [provider, plan] of [
    ["Relay", report.relayPlanContinuation],
    ["Cursor", report.cursorPlanContinuation],
  ] as const) {
    const name = `${provider} plan`;
    assert.equal(plan.status, "completed", `${name}: the request ends as completed.`);
    assert.equal(plan.prompts, 2, `${name}: the agent gets the request and one automatic continuation.`);
    assert.deepEqual(plan.errors, [], `${name}: the empty automatic continuation shows no error.`);
    assert.deepEqual(
      plan.notes,
      [sourceText("status.agent.planContinues", { current: 1, limit: 30 }), sourceText("status.agent.planStopped")],
      `${name}: the chat shows the continuation and the plan stop, with no retry warning.`,
    );
    assert.deepEqual(
      plan.unansweredErrors,
      [sourceText("error.provider.acpNoAnswer", { provider })],
      `${provider}: a user message with no answer shows the no-answer error.`,
    );
  }

  report.passed = true;
} finally {
  await stopClients(clients);
  await rm(root, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
