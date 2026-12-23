import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { AcpAgentClient } from "../src/backend/acp-client";
import { customAgentFlavor } from "../src/backend/acp-flavor";
import type { AppServerRequest } from "../src/backend/protocol";
import {
  installFakeAgent,
  readJsonl,
  runTurn,
  startThread,
  stopClients,
  type TurnResult,
  writeProviderReport,
} from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/kiro-open-step-stall-e2e");
const SCALE = 600;
const EXPECTED_LIMIT_MS = 30 * 60_000;
const LIMIT_MS = EXPECTED_LIMIT_MS / SCALE;
const STALL_MS = LIMIT_MS / 2;
const PAST_LIMIT_MS = LIMIT_MS * 2.5;
const TURN_TIMEOUT_MS = LIMIT_MS * 8;
const SUBAGENT_TURNS = ["subagent v2", "subagent v3", "subagent v2 then hang"] as const;

interface TimedTurn extends TurnResult {
  elapsedMs: number;
}

interface Report {
  passed: boolean;
  profileLimitMs: Record<string, number | null>;
  hang?: TimedTurn;
  cancels?: number;
  next?: TimedTurn;
  progress?: TimedTurn;
  approval?: TimedTurn;
  subagents: Partial<Record<(typeof SUBAGENT_TURNS)[number], TimedTurn>>;
  failure?: string;
}

const root = await mkdtemp(join(tmpdir(), "openbot-kiro-open-step-stall-e2e-"));
const log = join(root, "agent.jsonl");
const profile = customAgentFlavor("kiro-cli");
const report: Report = {
  passed: false,
  subagents: {},
  profileLimitMs: Object.fromEntries(
    ["kiro-cli", "C:\\Kiro\\kiro-cli.exe", "some-agent"].map((command) => [
      command,
      customAgentFlavor(command).openToolStallMs ?? null,
    ]),
  ),
};
const executable = join(root, "bin", "kiro-cli");
await installFakeAgent(executable, "kiro-open-step", {
  FAKE_LOG: log,
  FAKE_PROGRESS_MS: String(PAST_LIMIT_MS),
  FAKE_PROGRESS_GAP_MS: String(LIMIT_MS / 6),
});
const client = new AcpAgentClient({ executable, version: "", source: "system" }, 20_000, {
  provider: "acp",
  flavor: {
    ...profile,
    ...(profile.openToolStallMs === undefined ? {} : { openToolStallMs: profile.openToolStallMs / SCALE }),
  },
  label: "Kiro CLI",
  allowNoModels: true,
  argv: ["acp"],
  env: {},
  signInMessage: "Sign in to the fake agent.",
  turnStallMs: STALL_MS,
});

async function turn(thread: string, text: string): Promise<TimedTurn> {
  const started = performance.now();
  const result = await runTurn(client, thread, { text, timeoutMs: TURN_TIMEOUT_MS });
  return { ...result, elapsedMs: Math.round(performance.now() - started) };
}

function approvePastLimit(request: AppServerRequest): void {
  if (request.method.endsWith("/requestApproval"))
    setTimeout(() => client.respond(request.id, { decision: "accept" }), PAST_LIMIT_MS);
}

try {
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  client.on("request", approvePastLimit);
  client.start();
  const [hanging, printing, asking] = [
    await startThread(client, { cwd: workspace }),
    await startThread(client, { cwd: workspace }),
    await startThread(client, { cwd: workspace }),
  ];
  const hangThenNext = async () => {
    report.hang = await turn(hanging, "hang");
    report.next = await turn(hanging, "hello");
  };
  const results = await Promise.allSettled([
    hangThenNext(),
    turn(printing, "progress").then((result) => {
      report.progress = result;
    }),
    turn(asking, "approval").then((result) => {
      report.approval = result;
    }),
    ...SUBAGENT_TURNS.map(async (mode) => {
      report.subagents[mode] = await turn(await startThread(client, { cwd: workspace }), mode);
    }),
  ]);
  report.cancels = (await readJsonl<{ event: string }>(log)).filter((entry) => entry.event === "cancel").length;
  for (const result of results) if (result.status === "rejected") throw result.reason;

  assert.equal(report.profileLimitMs["kiro-cli"], EXPECTED_LIMIT_MS, "Kiro CLI has a 30-minute open step limit.");
  assert.equal(report.profileLimitMs["C:\\Kiro\\kiro-cli.exe"], EXPECTED_LIMIT_MS, "Kiro CLI on Windows has it too.");
  assert.equal(report.profileLimitMs["some-agent"], null, "An unknown custom agent keeps no limit.");
  assert.equal(report.hang?.status, "failed", "A Kiro command that never returns fails the turn.");
  assert.equal(
    report.hang?.error,
    sourceText("error.agent.stepStalled", {
      detail: sourceText("status.agent.commandRunning", { program: "Start-Process" }),
    }),
    "The chat names the hung command.",
  );
  assert.ok((report.hang?.elapsedMs ?? 0) >= LIMIT_MS, "The turn does not end before the limit.");
  assert.equal(report.cancels, 2, "Only the two hung sessions get session/cancel.");
  assert.equal(report.next?.status, "completed", "The next message in the same chat completes.");
  assert.equal(report.progress?.status, "completed", "A command that prints past the limit completes.");
  assert.ok((report.progress?.elapsedMs ?? 0) >= PAST_LIMIT_MS, "The printing command ran past the limit.");
  assert.equal(report.approval?.status, "completed", "A command that waits for the user past the limit completes.");
  assert.ok((report.approval?.elapsedMs ?? 0) >= PAST_LIMIT_MS, "The approval waited past the limit.");
  for (const mode of ["subagent v2", "subagent v3"] as const) {
    const subagent = report.subagents[mode];
    assert.equal(subagent?.status, "completed", `A subagent that works past the limit completes (${mode}).`);
    assert.ok((subagent?.elapsedMs ?? 0) >= PAST_LIMIT_MS, `The subagent worked past the limit (${mode}).`);
  }
  const hungAfterSubagent = report.subagents["subagent v2 then hang"];
  assert.equal(hungAfterSubagent?.status, "failed", "A command that hangs after a subagent still fails the turn.");
  assert.ok(
    (hungAfterSubagent?.elapsedMs ?? 0) >= PAST_LIMIT_MS + LIMIT_MS,
    "The limit starts again when the subagent ends.",
  );
  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await stopClients([client]);
  process.stdout.write(await writeProviderReport(OUT, report));
  await rm(root, { recursive: true, force: true });
}
if (!report.passed) process.exitCode = 1;
