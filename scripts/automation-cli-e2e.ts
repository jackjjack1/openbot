import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type AgentModelOption,
  DEFAULT_AGENT_DEFAULTS,
  type Routine,
  type UpdateAgentInput,
} from "@openbot/contracts/ipc";
import { ContextResetBusyError } from "@openbot/contracts/team-protocol/context-reset-v1";
import { sourceText } from "@openbot/i18n/source";
import { registerSecretValue } from "@openbot/logging";
import { RoutineInputError } from "@openbot/team-client/routine-schedule";
import { Effect } from "effect";
import { AgentSettingsRefused } from "../src/backend/agent/agent-settings-refused";
import { UnlistedPromptAnswer } from "../src/backend/agent/inactive-attention-request";
import { AgentLifecycleFailed } from "../src/backend/agent-service";
import { AgentInstructionsRefusedError } from "../src/main/agent-instructions-files";
import {
  AutomationServer,
  type AutomationServerOptions,
  type AutomationTeammateInput,
  type UpdatedAgent,
} from "../src/main/automation-server";

const root = mkdtempSync(join(tmpdir(), "automation-service-"));
const project = resolve(import.meta.dirname, "..");
const reportDirectory = join(project, ".openbot-build", "automation-cli-e2e");
const executable = join(project, "resources", "cli", "openbot-cli.mjs");

type State = NonNullable<ReturnType<AutomationServerOptions["delivery"]>>;
type Execution = {
  code: number;
  stdout: string;
  stderr: string;
};

const outcomes = new Map([
  ["please fail", "error"],
  ["ask me", "question"],
  ["forever", "timeout"],
  ["behind a question", "blocked"],
  ["restart", "reconnect"],
]);

function waitingTurn(agentId: string, text: string, id: string) {
  const scenario = outcomes.get(text);
  let count = 0;
  const read = (): State => {
    count++;
    const turnId = count > 1 ? `turn-${id}` : null;
    const common = { turnId, recipientAgentId: agentId, error: null };
    if (count === 1 || scenario === "blocked") return { ...common, status: "queued" };
    if (count === 2 && scenario === "reconnect") restarted = restart();
    if (count === 2 || scenario === "question" || scenario === "timeout") return { ...common, status: "running" };
    return scenario === "error"
      ? { ...common, error: "The provider stopped.", status: "failed" }
      : { ...common, status: "completed" };
  };
  return { read, attention: scenario === "blocked" || scenario === "question" ? agentId : null };
}

const agents = [
  {
    id: "agent-ada",
    name: "Ada",
    allowAutomation: true,
    provider: "claude",
    model: "claude-sonnet-5-5",
    reasoningEffort: "high",
  },
  {
    id: "agent-bo",
    name: "Bo",
    allowAutomation: false,
    provider: "claude",
    model: "claude-sonnet-5-5",
    reasoningEffort: "high",
  },
  {
    id: "agent-cy",
    name: "Cy",
    allowAutomation: true,
    provider: "codex",
    model: "gpt-6.2-astra",
    reasoningEffort: "high",
    providerAccountId: "a1111111111111111",
  },
] as const;
function model(
  provider: AgentModelOption["provider"],
  id: string,
  defaultReasoningEffort: AgentModelOption["defaultReasoningEffort"],
  supportedReasoningEfforts: AgentModelOption["supportedReasoningEfforts"],
): AgentModelOption {
  return { provider, id, name: id, description: "", defaultReasoningEffort, supportedReasoningEfforts };
}
const models = [
  model("claude", "claude-sonnet-5-5", "high", ["low", "medium", "high"]),
  model("claude", "claude-opus-5-5", "high", ["low", "medium", "high", "max"]),
  model("codex", "gpt-5.5", "medium", ["low", "medium"]),
  model("opencode", "opencode/big-pickle", "medium", ["low", "medium"]),
];
const secondAccountModels = [model("codex", "gpt-6.2-astra", "medium", ["low", "medium", "high", "max"])];
const deliveries = new Map<string, ReturnType<typeof waitingTurn>>();
const updates: UpdateAgentInput[] = [];
const cleared: string[] = [];
const teammates: AutomationTeammateInput[] = [];
const routines = new Map<string, Routine>();
const instructions = new Map<string, string>([["agent-ada", "# Ada\nBe brief."]]);
let busy = false;
let approvalCommand: string | null = null;
let openQuestion: { detached?: true } | null = null;
let automationRunsPerHour = DEFAULT_AGENT_DEFAULTS.automationRunsPerHour;
let turnedOff: ReadonlySet<string> | undefined;

const options: AutomationServerOptions = {
  root,
  listAgents: () => agents,
  agentDefaults: () => ({ ...DEFAULT_AGENT_DEFAULTS, automationRunsPerHour }),
  agentModels: (choice) =>
    choice.provider === "codex" && choice.providerAccountId === "a1111111111111111"
      ? [...models, ...secondAccountModels]
      : models,
  poolModel: (provider, id) =>
    provider === "codex" && id === "gpt-pool-1" ? model("codex", "gpt-pool-1", "medium", ["low", "medium"]) : undefined,
  hiddenModels: () => turnedOff,
  providerStatuses: () => [{ id: "opencode", state: "not-installed", message: null }],
  listRoutines: (agentId) => [...routines.values()].filter((routine) => routine.agentId === agentId),
  createRoutine: (input) => {
    const id = `routine-${routines.size + 1}`;
    const routine: Routine = {
      id,
      agentId: input.agentId,
      name: input.name,
      instruction: input.instruction,
      active: input.active,
      timezone: input.timezone,
      trigger: {
        id: `trigger-${id}`,
        routineId: id,
        schedule: input.schedule,
        nextRunAt: "2026-12-16T09:00:00.000Z",
        createdAt: "2026-12-15T09:00:00.000Z",
        updatedAt: "2026-12-15T09:00:00.000Z",
      },
      createdAt: "2026-12-15T09:00:00.000Z",
      updatedAt: "2026-12-15T09:00:00.000Z",
    };
    routines.set(id, routine);
    return routine;
  },
  updateRoutine: (input) => {
    const current = routines.get(input.routineId);
    if (!current || current.agentId !== input.agentId) throw new RoutineInputError("This routine no longer exists.");
    const routine: Routine = {
      ...current,
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.instruction === undefined ? {} : { instruction: input.instruction }),
      ...(input.active === undefined ? {} : { active: input.active }),
      ...(input.schedule === undefined ? {} : { trigger: { ...current.trigger, schedule: input.schedule } }),
    };
    routines.set(routine.id, routine);
    return routine;
  },
  deleteRoutine: (input) => {
    const current = routines.get(input.routineId);
    if (!current || current.agentId !== input.agentId)
      return Effect.fail({ cause: new RoutineInputError("This routine no longer exists.") });
    routines.delete(input.routineId);
    return Effect.void;
  },
  readInstructions: async (agentId) => {
    const text = instructions.get(agentId);
    return { fileName: "AGENTS.md", exists: text !== undefined, text: text ?? "" };
  },
  saveInstructions: async (input) => {
    if ((instructions.get(input.agentId) ?? "") !== input.expected)
      throw new AgentInstructionsRefusedError("The instructions changed. Read them again.");
    instructions.set(input.agentId, input.text);
    return { fileName: "AGENTS.md", exists: true, text: input.text };
  },
  createTeammate: (input) => {
    teammates.push(input);
    const agent: UpdatedAgent = {
      id: `agent-new-${teammates.length}`,
      name: input.name,
      title: input.title ?? "",
      description: input.description,
      provider: input.runtime.provider ?? "claude",
      model: input.runtime.model ?? "claude-sonnet-5-5",
      reasoningEffort: input.runtime.reasoningEffort ?? "high",
    };
    return Effect.succeed(agent);
  },
  runRoutine() {
    assert.fail("This CLI scenario must not start a routine.");
  },
  sendMessage: ({ agentId, text }) => {
    const key = `delivery-${1 + deliveries.size}`;
    deliveries.set(key, waitingTurn(agentId, text, key));
    return Effect.succeed({
      deliveries: [{ recipientAgentId: agentId, id: key, position: 1, status: "queued" as const }],
      messageId: `message-${key}`,
    });
  },
  getLocalAttention: (agentId) => {
    const waiting = Array.from(deliveries.values()).at(-1)?.attention === agentId;
    return {
      prompts: openQuestion
        ? [
            {
              requestId: "prompt-1",
              requiresOpenBot: false,
              questions: [{ id: "build", header: "Build", question: "Which build?", isSecret: false, options: null }],
              ...openQuestion,
            },
          ]
        : [],
      approvals:
        waiting && approvalCommand
          ? [
              {
                requestId: "approval-1",
                agentId,
                threadId: "thread-ada",
                turnId: "turn-ada",
                kind: "command" as const,
                command: approvalCommand,
                cwd: null,
                reason: null,
                grantRoot: null,
                permissions: null,
              },
            ]
          : [],
      browserTakeovers: waiting ? [{ requestId: "takeover-1", requiresOpenBot: true }] : [],
    };
  },
  respondToLocalAttention: (_agentId, input) =>
    input.kind === "prompt" && input.requestId === "choice-only"
      ? Effect.fail(
          new AgentLifecycleFailed({
            operation: "respondToLocalAttention",
            cause: new UnlistedPromptAnswer(sourceText("error.backend.promptChoiceOnly")),
          }),
        )
      : Effect.void,
  delivery: (id) => deliveries.get(id)?.read() ?? null,
  turnAnswer: (_, turn) => `Answer of ${turn}`,
  updateAgent: (change) => {
    if (busy) return Effect.fail({ cause: new AgentSettingsRefused("Wait until the agent is idle.") });
    if (change.providerAccountId === "a0000000000000000") return Effect.fail({ cause: new Error("disk full") });
    updates.push(change);
    const { provider, model, reasoningEffort, name } = agents[0];
    const saved: UpdatedAgent = {
      provider: change.provider ?? provider,
      model: change.model ?? model,
      reasoningEffort: change.reasoningEffort ?? reasoningEffort,
      id: change.agentId,
      title: change.title ?? "",
      description: change.description ?? "",
      name: change.name ?? name,
    };
    return Effect.succeed(change.providerAccountId ? { ...saved, providerAccountId: change.providerAccountId } : saved);
  },
  clearAgentContext: (id) => {
    if (!busy) {
      cleared.push(id);
      return Effect.void;
    }
    const cause = new ContextResetBusyError("Wait for the active turn to finish.");
    return Effect.fail({ cause });
  },
};
let server = new AutomationServer(options);
let restarted: Promise<void> | null = null;
function restart(): Promise<void> {
  const old = server;
  server = new AutomationServer(options);
  return Effect.runPromise(Effect.andThen(old.stop(), server.sync()));
}

const checks: { name: string; passed: boolean; detail: object | null }[] = [];
const outputs: string[] = [];
const parsed = (result: Execution) => JSON.parse(result.stdout);

function cli(args: string[], input = "", directory = root): Promise<Execution> {
  const env = { ...process.env, OPENBOT_AUTOMATION_DIR: directory };
  return new Promise((resolve, reject) => {
    const child = execFile(
      "node",
      [executable, ...args],
      { encoding: "utf8", timeout: 30000, env },
      (cause, stdout, stderr) => {
        if (cause && typeof cause.code !== "number") {
          reject(cause);
          return;
        }
        resolve({ code: typeof cause?.code === "number" ? cause.code : 0, stdout, stderr });
      },
    );
    child.stdin?.end(input);
  });
}

async function interruptedReply(): Promise<void> {
  const folder = mkdtempSync(join(root, "broken-reply-"));
  let clearRequests = 0;
  const partial = createServer((request, response) => {
    if (request.url === "/v1/agents") {
      response.end(JSON.stringify(agents));
      return;
    }
    if (request.url === "/v1/agents/agent-ada/context/clear") clearRequests++;
    response.writeHead(200, { "Content-Length": "256", Connection: "close" });
    response.end('{"cleared":');
  });
  try {
    await new Promise<void>((ready, reject) => {
      partial.once("error", reject);
      partial.listen(0, "127.0.0.1", ready);
    });
    const address = partial.address();
    assert(address && typeof address !== "string");
    writeFileSync(join(folder, "url"), `http://127.0.0.1:${address.port}`);
    writeFileSync(join(folder, "token"), "local-test");
    const output = await cli(["agent", "new-chat", "Ada", "--json"], "", folder);
    const result = parsed(output);
    checks.push({
      name: "A truncated success reply cannot confirm a new chat or repeat the request",
      passed: clearRequests === 1 && output.code === 1 && result.ok === false && result.cleared === undefined,
      detail: { clearRequests, code: output.code },
    });
  } finally {
    partial.closeAllConnections();
    partial.close();
  }
}

async function check(
  name: string,
  command: string[],
  exit: number,
  accepts: (result: Execution) => boolean,
  input?: string,
) {
  const result = await cli(command, input);
  const { stdout, stderr, code } = result;
  outputs.push(stdout, stderr);
  const detail = {
    code,
    expected: exit,
    stdoutBytes: Buffer.byteLength(stdout),
    stderrBytes: Buffer.byteLength(stderr),
  };
  checks.push({ name, detail, passed: code === exit && accepts(result) });
}

function jsonCase(name: string, args: string[], exit: number, expected: Record<string, string>, input?: string) {
  return check(
    name,
    [...args, "--json"],
    exit,
    (result) => {
      const value = parsed(result);
      return Object.entries(expected).every(([key, text]) => value[key] === text);
    },
    input,
  );
}
async function postSettings(
  agentId: string,
  body: Pick<UpdateAgentInput, "reasoningEffort"> | Pick<UpdateAgentInput, "provider">,
): Promise<number> {
  return post(`/v1/agents/${agentId}/settings`, body);
}
interface RawRequest {
  answers?: Record<string, string[]>;
  name?: string;
  description?: string;
  initialMessage?: string;
  access?: string;
  text?: string;
  expected?: string;
  reasoningEffort?: UpdateAgentInput["reasoningEffort"];
  provider?: UpdateAgentInput["provider"];
}

function connectionValue(file: "url" | "token") {
  return readFileSync(join(root, file), "utf8").trim();
}

async function post(path: string, body: RawRequest): Promise<number> {
  const url = connectionValue("url");
  const bearer = connectionValue("token");
  const response = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  outputs.push(await response.text());
  return response.status;
}

let completed = false;
try {
  await Effect.runPromise(server.sync());
  const token = connectionValue("token");

  await check("The list omits agents that disable scripts", ["list", "--json"], 0, (output) => {
    const { ok, agents: rows } = parsed(output);
    return ok === true && rows.length === 2 && rows[0].name === "Ada" && rows[1].name === "Cy";
  });
  const answer = (index: number) => `Answer of turn-delivery-${index}`;
  await jsonCase("Queue a message by name", ["run", "ada", "first"], 0, { deliveryId: "delivery-1", status: "queued" });
  await check(
    "Read plain text after completion",
    ["run", "Ada", "second", "--wait"],
    0,
    ({ stdout }) => stdout.trim() === answer(2),
  );
  await jsonCase(
    "Read a message from stdin by agent ID",
    ["run", "agent-ada", "-", "--wait"],
    0,
    { answer: answer(3), status: "completed" },
    "third",
  );
  await jsonCase("Return the provider failure", ["run", "Ada", "please fail", "--wait"], 1, {
    error: "The provider stopped.",
    status: "failed",
  });
  await jsonCase("Stop for an answer", ["run", "Ada", "ask me", "--wait"], 3, { state: "needs-person" });
  await check(
    "Stop waiting at the time limit",
    ["run", "Ada", "forever", "--timeout", "3s", "--wait"],
    4,
    ({ stdout }) => stdout.includes("Timed out"),
  );
  await jsonCase("Read a finished request again", ["status", "Ada", "delivery-2"], 0, { answer: answer(2) });
  await check(
    "a task queued behind a question exits 3",
    ["run", "Ada", "behind a question", "--wait", "--json"],
    3,
    (run) => parsed(run).state === "needs-person",
  );
  openQuestion = { detached: true };
  await jsonCase(
    "A question that no longer holds the turn does not stop the wait",
    ["run", "Ada", "go on", "--wait"],
    0,
    {
      status: "completed",
    },
  );
  openQuestion = {};
  await jsonCase("A question with no mark stops the wait", ["run", "Ada", "hold", "--wait"], 3, {
    state: "needs-person",
  });
  openQuestion = null;
  await check("status of an unknown delivery exits 1", ["status", "Ada", "delivery-404"], 1, (run) => {
    return run.stderr.length > 0;
  });
  const sent = deliveries.size;
  await check(
    "a wrong --timeout exits 2 and sends nothing",
    ["run", "Ada", "hello", "--wait", "--timeout", "soon"],
    2,
    (run) => {
      return run.stderr.length > 0 && deliveries.size === sent;
    },
  );
  const cliError = (name: string, args: string[], exit: number, explanation: string) =>
    check(name, args, exit, ({ stderr }) => stderr.includes(explanation));
  await cliError("Hide the disabled agent", ["run", "Bo", "test"], 5, 'No agent "Bo"');
  await cliError("Require message text", ["run", "Ada"], 2, "Usage:");
  const oldUrl = connectionValue("url");
  await check(
    "Resume the active request on the new server",
    ["run", "Ada", "restart", "--json", "--wait"],
    0,
    (result) => parsed(result).status === "completed" && oldUrl !== connectionValue("url"),
  );
  await restarted;
  const newToken = connectionValue("token");
  const account = "a0123456789abcdef";
  await check(
    "Change the runtime account",
    ["agent", "set-account", "Ada", account],
    0,
    ({ stdout }) => updates.at(-1)?.providerAccountId === account && stdout.includes(`account ${account}`),
  );
  const selected = "claude-opus-5-5";
  await check(
    "Save the model and reasoning effort",
    ["agent", "set-model", "Ada", selected, "--effort", "max", "--json"],
    0,
    (result) => updates.at(-1)?.reasoningEffort === "max" && parsed(result).agent.model === selected,
  );
  await check(
    "set-model takes the provider from the model",
    ["agent", "set-model", "Ada", "gpt-5.5"],
    0,
    ({ stdout }) => {
      const update = updates.at(-1);
      return (
        update?.provider === "codex" &&
        update.model === "gpt-5.5" &&
        update.reasoningEffort === "medium" &&
        stdout.trim() === "Ada: codex gpt-5.5 (medium), account default."
      );
    },
  );
  await check(
    "set-model accepts a model of a pooled account",
    ["agent", "set-model", "Ada", "gpt-pool-1", "--provider", "codex"],
    0,
    () => updates.at(-1)?.provider === "codex" && updates.at(-1)?.model === "gpt-pool-1",
  );
  const effortStatus = await postSettings("agent-cy", { reasoningEffort: "max" });
  checks.push({
    name: "an effort change checks the models of the agent's own account",
    passed: effortStatus === 200 && updates.at(-1)?.agentId === "agent-cy" && updates.at(-1)?.reasoningEffort === "max",
    detail: { effortStatus, update: updates.at(-1) },
  });
  turnedOff = new Set(["claude-sonnet-5-5"]);
  const shownStatus = await postSettings("agent-ada", { provider: "claude" });
  turnedOff = undefined;
  checks.push({
    name: "a provider-only change skips a model that an admin turned off",
    passed: shownStatus === 200 && updates.at(-1)?.provider === "claude" && updates.at(-1)?.model === "claude-opus-5-5",
    detail: { shownStatus, update: updates.at(-1) },
  });
  const updateCount = updates.length;
  await check(
    "a model of another account is not available to an agent on the default account",
    ["agent", "set-model", "Ada", "gpt-6.2-astra"],
    1,
    (run) => run.stderr.includes("gpt-6.2-astra") && updates.length === updateCount,
  );
  await check(
    "an effort that the model does not support exits 1",
    ["agent", "set-model", "Ada", "claude-sonnet-5-5", "--effort", "max"],
    1,
    (run) => run.stderr.includes("max") && updates.length === updateCount,
  );
  await check(
    "a model of a provider that is not installed exits 1 with the reason",
    ["agent", "set-model", "Ada", "opencode/big-pickle"],
    1,
    (run) => run.stderr.includes("OpenCode is not installed.") && updates.length === updateCount,
  );
  await check(
    "an unexpected update failure exits 1 without its detail",
    ["agent", "set-account", "Ada", "a0000000000000000"],
    1,
    (run) => run.stderr.includes("internal error") && !run.stderr.includes("disk full"),
  );
  await cliError(
    "Reject invalid account paths",
    ["agent", "set-account", "Ada", "../x"],
    1,
    "providerAccountId is invalid.",
  );
  const newChat = ["agent", "new-chat"];
  await check(
    "Start a separate conversation",
    [...newChat, "Ada", "--json"],
    0,
    (result) => cleared.at(-1) === "agent-ada" && parsed(result).cleared === true,
  );
  await cliError("Require an agent to start a conversation", newChat, 2, "Usage:");
  await interruptedReply();
  automationRunsPerHour = 2;
  await check("a message under the limit is accepted", ["run", "Ada", "hello"], 0, () => true);
  await check("a message at the limit is accepted", ["run", "Ada", "hello"], 0, () => true);
  const beforeLimit = deliveries.size;
  await check("a message over the account limit exits 1 with the limit", ["run", "Ada", "hello"], 1, (run) => {
    return run.stderr.includes("2 message or routine requests") && deliveries.size === beforeLimit;
  });
  automationRunsPerHour = 3;
  await check("a raised limit accepts the next message at once", ["run", "Ada", "hello"], 0, () => {
    return deliveries.size === beforeLimit + 1;
  });
  automationRunsPerHour = 10;
  const shortVaultPassword = "nt-ad";
  registerSecretValue(shortVaultPassword, { allowShort: true });
  registerSecretValue("gentI", { allowShort: true });
  approvalCommand = `echo ${shortVaultPassword}`;
  await check("a short saved secret inside an agent ID keeps the ID in the list", ["list", "--json"], 0, (run) => {
    return parsed(run).agents[0]?.id === "agent-ada";
  });
  await check(
    "a short saved secret inside an agent ID still finds the agent by ID and redacts the approval",
    ["run", "agent-ada", "ask me", "--wait", "--json"],
    3,
    (run) => {
      const approval = parsed(run).pending.approvals[0];
      return approval?.agentId === "agent-ada" && approval.command === "echo [redacted]";
    },
  );
  approvalCommand = null;
  await check(
    "agent create makes a teammate with the parent's setup and a retry key",
    ["agent", "create", "Ada", "Helper", "--description", "Reviews PRs", "--task", "Say hi", "--title", "QA", "--json"],
    0,
    (run) => {
      const value = parsed(run);
      const input = teammates.at(-1);
      return (
        value.agent.id === "agent-new-1" &&
        value.agent.localScripts === false &&
        input?.parentId === "agent-ada" &&
        input.title === "QA" &&
        input.initialMessage === "Say hi" &&
        Object.keys(input.runtime).length === 0 &&
        input.operationId?.startsWith("automation:cli-") === true
      );
    },
  );
  await check(
    "agent create with a model sends the checked model",
    ["agent", "create", "Ada", "Opus", "--description", "Plans", "--task", "-", "--model", "claude-opus-5-5"],
    0,
    (run) => {
      const runtime = teammates.at(-1)?.runtime;
      return (
        run.stdout.includes("claude-opus-5-5") &&
        teammates.at(-1)?.initialMessage === "Plan the release" &&
        runtime?.provider === "claude" &&
        runtime.model === "claude-opus-5-5" &&
        runtime.reasoningEffort === "high"
      );
    },
    "Plan the release",
  );
  await check(
    "agent create with only an effort checks it on the parent's own account",
    ["agent", "create", "Cy", "Fast", "--description", "Runs", "--task", "go", "--effort", "max"],
    0,
    () => {
      const input = teammates.at(-1);
      return input?.parentId === "agent-cy" && input.runtime.reasoningEffort === "max" && !input.runtime.provider;
    },
  );
  const teammateCount = teammates.length;
  await check(
    "agent create refuses a model that the providers do not list",
    ["agent", "create", "Ada", "X", "--description", "d", "--task", "go", "--model", "gpt-6.2-astra"],
    1,
    (run) => run.stderr.includes("gpt-6.2-astra") && teammates.length === teammateCount,
  );
  const widened = await post("/v1/agents/agent-ada/agents", {
    name: "Root",
    description: "d",
    initialMessage: "go",
    access: "full",
  });
  checks.push({
    name: "agent create refuses fields such as access",
    passed: widened === 400 && teammates.length === teammateCount,
    detail: { widened },
  });
  await check("agent create needs a task", ["agent", "create", "Ada", "X", "--description", "d"], 2, (run) => {
    return run.stderr.includes("Usage:") && teammates.length === teammateCount;
  });
  await check(
    "agent create from an agent without Local scripts is refused",
    ["agent", "create", "Bo", "X", "--description", "d", "--task", "go"],
    5,
    () => teammates.length === teammateCount,
  );
  await check(
    "agent profile changes only the given fields",
    ["agent", "profile", "Ada", "--title", "Lead", "--description", "Leads the team", "--json"],
    0,
    (run) => {
      const update = updates.at(-1);
      return (
        parsed(run).agent.title === "Lead" &&
        update?.title === "Lead" &&
        update.description === "Leads the team" &&
        update.name === undefined &&
        update.provider === undefined
      );
    },
  );
  await check("agent profile needs a field", ["agent", "profile", "Ada"], 2, (run) => run.stderr.includes("Usage:"));
  await check("agent instructions prints the file", ["agent", "instructions", "Ada"], 0, (run) => {
    return run.stdout === "# Ada\nBe brief.\n";
  });
  const instructionsFile = join(root, "instructions.md");
  writeFileSync(instructionsFile, "# Ada\nBe thorough.\n");
  await check(
    "agent instructions --set replaces the file",
    ["agent", "instructions", "Ada", "--set", instructionsFile],
    0,
    () => {
      return instructions.get("agent-ada") === "# Ada\nBe thorough.\n";
    },
  );
  await check(
    "agent instructions --set - reads standard input",
    ["agent", "instructions", "Ada", "--set", "-", "--json"],
    0,
    (run) => parsed(run).instructions.text === "From stdin" && instructions.get("agent-ada") === "From stdin",
    "From stdin",
  );
  const typed = { answers: { "question-0": ["Make it shorter first"] } };
  const accepted = await post("/v1/agents/agent-ada/prompts/open-question/answer", typed);
  const unlisted = await post("/v1/agents/agent-ada/prompts/choice-only/answer", typed);
  checks.push({
    name: "an answer that is no listed choice is refused",
    passed: accepted === 200 && unlisted === 400,
    detail: { accepted, unlisted },
  });
  const stale = await post("/v1/agents/agent-ada/instructions", { text: "late", expected: "old text" });
  checks.push({
    name: "an instructions save with an old expected text is refused",
    passed: stale === 409 && instructions.get("agent-ada") === "From stdin",
    detail: { stale },
  });
  const instructionsSecret = "obk-e2e-7f3a9c2d4b6e8f1a";
  registerSecretValue(instructionsSecret);
  instructions.set("agent-ada", `# Ada\nKey: ${instructionsSecret}\n`);
  const shown = await cli(["agent", "instructions", "Ada", "--json"]);
  outputs.push(shown.stdout, shown.stderr);
  const shownText: string = JSON.parse(shown.stdout).instructions.text;
  const overwrite = await post("/v1/agents/agent-ada/instructions", { text: shownText.replace("Key", "Token") });
  checks.push({
    name: "a save that writes a mask over a hidden secret is refused",
    passed:
      !shownText.includes(instructionsSecret) &&
      shownText.includes("[redacted]") &&
      overwrite === 409 &&
      instructions.get("agent-ada")?.includes(instructionsSecret) === true,
    detail: { overwrite },
  });
  const replaced = await post("/v1/agents/agent-ada/instructions", { text: "# Ada\nNo key.\n", expected: shownText });
  checks.push({
    name: "a save with the masked text as expected replaces the file",
    passed: replaced === 200 && instructions.get("agent-ada") === "# Ada\nNo key.\n",
    detail: { replaced },
  });
  await check(
    "routine create saves an active routine in the server timezone",
    [
      "routine",
      "create",
      "Ada",
      "Standup",
      "--instruction",
      "Post the plan",
      "--schedule",
      '{"kind":"daily","time":"09:00"}',
      "--json",
    ],
    0,
    (run) => {
      const routine = parsed(run).routine;
      return (
        routine.id === "routine-1" &&
        routine.active === true &&
        routine.timezone === Intl.DateTimeFormat().resolvedOptions().timeZone &&
        routine.trigger.schedule.time === "09:00"
      );
    },
  );
  await check(
    "routine create with a schedule that is not JSON exits 2",
    ["routine", "create", "Ada", "Bad", "--instruction", "x", "--schedule", "daily"],
    2,
    () => routines.size === 1,
  );
  await check(
    "routine create with an invalid schedule exits 1",
    ["routine", "create", "Ada", "Bad", "--instruction", "x", "--schedule", '{"kind":"daily","time":"25:99"}'],
    1,
    (run) => run.stderr.length > 0 && routines.size === 1,
  );
  await check(
    "routine update pauses a routine",
    ["routine", "update", "Ada", "routine-1", "--pause", "--name", "Plan"],
    0,
    () => {
      const routine = routines.get("routine-1");
      return routine?.active === false && routine.name === "Plan";
    },
  );
  await check("routine list shows the routine", ["routine", "list", "Ada"], 0, (run) => {
    return run.stdout.trim() === "routine-1\tpaused\tPlan";
  });
  await check(
    "routine update of another agent's routine exits 1",
    ["routine", "update", "Cy", "routine-1", "--resume"],
    1,
    () => {
      return routines.get("routine-1")?.active === false;
    },
  );
  await check(
    "routine delete removes the routine",
    ["routine", "delete", "Ada", "routine-1"],
    0,
    () => routines.size === 0,
  );
  await check("routine delete of an unknown routine exits 1", ["routine", "delete", "Ada", "routine-1"], 1, (run) => {
    return run.stderr.includes("no longer exists");
  });
  busy = true;
  await cliError(
    "Block account changes during a turn",
    ["agent", "set-account", "Ada", "default"],
    1,
    "Wait until the agent is idle.",
  );
  await check(
    "Keep the current chat during a turn",
    [...newChat, "Ada"],
    1,
    ({ stderr }) => cleared.length === 1 && stderr.includes("Wait for the active turn to finish."),
  );
  busy = false;
  await Effect.runPromise(server.stop());
  await cliError("Report a stopped server", ["list"], 5, "OpenBot is not running");
  await check("a wrong command line exits 2 also when the app is stopped", ["agent", "foo", "Ada"], 2, (run) =>
    run.stderr.includes("Usage:"),
  );
  const exposed = [token, newToken].some((credential) => outputs.some((line) => line.includes(credential)));
  checks.push({ name: "Keep both credentials out of all responses", detail: null, passed: !exposed });
  assert(
    checks.every((item) => item.passed),
    "A CLI check failed. Read the report.",
  );
  completed = true;
} finally {
  await Effect.runPromise(server.stop());
  rmSync(root, { force: true, recursive: true });
  mkdirSync(reportDirectory, { recursive: true });
  const summary = JSON.stringify({ passed: completed, checks }, null, 2);
  writeFileSync(join(reportDirectory, "report.json"), summary);
  for (const { passed, name } of checks) process.stdout.write(`${passed ? "ok" : "FAILED"} ${name}\n`);
}
