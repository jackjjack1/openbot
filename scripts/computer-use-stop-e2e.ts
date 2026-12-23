import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import * as targetWindow from "../src/main/computer-use-target-window";
import { computerUseTrayItems } from "../src/main/computer-use-tray-menu";
import { CuaDriverDaemonClient } from "../src/main/cua-driver-daemon-client";
import { CuaDriverRuntime } from "../src/main/cua-driver-runtime";

const OUT = resolve(import.meta.dirname, "../.openbot-build/computer-use-stop");
const DRIVER = resolve(import.meta.dirname, `../build/cua-driver/${process.platform}/${process.arch}/cua-driver`);
const ELECTRON = resolve(import.meta.dirname, "../node_modules/electron/dist/electron");
const WINDOW_TITLE = "Computer Use stop E2E window";
const WINDOW_APP = `const { app, BrowserWindow } = require("electron");
app.disableHardwareAcceleration();
app.whenReady().then(() => new BrowserWindow({ width: 500, height: 400, x: 50, y: 50, title: ${JSON.stringify(WINDOW_TITLE)} }));
`;
const WAIT_LIMIT_MS = 15_000;
const WATCH_AFTER_STOP_MS = 2_000;
const MANY_SESSIONS = 100;
const CALLS_AFTER_OTHER_TURN_ENDS = 5;
const MAIN_THREAD = "thread-main";
const TASK_THREAD = "thread-task";

interface CallRecord {
  tool: string;
  start: number;
  end: number;
  ok: boolean;
  text: string;
}

interface DrivenAgent {
  id: string;
  name: string;
  pid: number;
  pointer: { x: number; y: number };
  window: { id: number; bounds: { x: number; y: number; width: number; height: number } };
  client: Client;
  calls: CallRecord[];
  running: boolean;
  loop: Promise<void>;
}

const PROBE_TOOL = "list_windows";

const probes = (agent: DrivenAgent): CallRecord[] => agent.calls.filter((call) => call.tool === PROBE_TOOL);

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function until<T>(read: () => T | Promise<T>, label: string, limitMs = WAIT_LIMIT_MS): Promise<NonNullable<T>> {
  const deadline = performance.now() + limitMs;
  while (performance.now() < deadline) {
    const value = await read();
    if (value) return value;
    await pause(5);
  }
  throw new Error(`Timed out: ${label}`);
}

function answerText(result: unknown): string {
  if (!isDynamicRecord(result) || !Array.isArray(result.content)) return "";
  const first = result.content[0];
  return isDynamicRecord(first) && typeof first.text === "string" ? first.text.slice(0, 200) : "";
}

async function connectAgent(runtime: CuaDriverRuntime, id: string): Promise<Client> {
  const config = runtime.mcpServerConfig(id);
  if (!config) throw new Error("The driver gave no MCP configuration.");
  const env: Record<string, string> = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" };
  for (const entry of config.env) env[entry.key] = entry.value;
  const transport = new StdioClientTransport({ command: config.command, args: config.args, env, stderr: "ignore" });
  const client = new Client({ name: `computer-use-stop-e2e-${id}`, version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function startAgent(
  runtime: CuaDriverRuntime,
  spec: Omit<DrivenAgent, "client" | "calls" | "running" | "loop">,
): Promise<DrivenAgent> {
  const client = await connectAgent(runtime, spec.id);
  const agent: DrivenAgent = { ...spec, client, calls: [], running: true, loop: Promise.resolve() };
  agent.loop = drive(agent);
  return agent;
}

async function drive(agent: DrivenAgent): Promise<void> {
  let step = 0;
  while (agent.running) {
    const tool = step % 2 === 0 ? PROBE_TOOL : "move_cursor";
    const args = tool === PROBE_TOOL ? { pid: agent.pid } : agent.pointer;
    const start = performance.now();
    try {
      const result = await agent.client.callTool({ name: tool, arguments: args });
      agent.calls.push({ tool, start, end: performance.now(), ok: result.isError !== true, text: answerText(result) });
    } catch (error) {
      const text = error instanceof Error ? error.message.slice(0, 200) : String(error);
      agent.calls.push({ tool, start, end: performance.now(), ok: false, text });
    }
    step += 1;
    await pause(20);
  }
}

interface Answer {
  ok: boolean;
  text: string;
}

async function call(client: Client, name: string, args: DynamicRecord = {}): Promise<Answer> {
  const result = await client.callTool({ name, arguments: args });
  return { ok: result.isError !== true, text: answerText(result) };
}

async function openWindow(directory: string): Promise<ChildProcess | null> {
  if (process.platform !== "linux") return null;
  const app = join(directory, "window");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "computer-use-stop-window", main: "main.cjs" }));
  writeFileSync(join(app, "main.cjs"), WINDOW_APP);
  return spawn(ELECTRON, ["--no-sandbox", `--user-data-dir=${join(directory, "window-data")}`, app], {
    stdio: "ignore",
  });
}

async function windowTarget(client: Client): Promise<{ pid: number; window_id: number }> {
  return until(async () => {
    const { structuredContent } = await client.callTool({ name: PROBE_TOOL, arguments: {} });
    const windows = isDynamicRecord(structuredContent) ? structuredContent.windows : null;
    const found = Array.isArray(windows)
      ? windows.find((window) => isDynamicRecord(window) && window.title === WINDOW_TITLE)
      : undefined;
    return isDynamicRecord(found) ? { pid: Number(found.pid), window_id: Number(found.window_id) } : null;
  }, "the test window opens");
}

async function pipelinedCallsCase(
  runtime: CuaDriverRuntime,
  agentId: string,
  target: { pid: number; window_id: number } | null,
) {
  const address = runtime.mcpServerConfig(agentId)?.args.at(-1);
  if (!target || !address) return null;
  const socket = connect(address);
  const answers: string[] = [];
  let pending = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    const lines = `${pending}${chunk}`.split("\n");
    pending = lines.pop() ?? "";
    answers.push(...lines);
  });
  const line = (name: string, args: DynamicRecord = {}) =>
    `${JSON.stringify({ method: "call", name, args: { ...args, session: "pipelined" }, session_id: "stop-e2e-pipelined", observation_origin: "mcp_proxy" })}\n`;
  try {
    runtime.agentTurnStarted(agentId, "turn-pipelined");
    socket.write(line(PROBE_TOOL));
    await until(() => answers.length === 1, "the pipelined session starts");
    socket.write(line("get_window_state", target) + line(PROBE_TOOL));
    await pause(50);
    await Effect.runPromise(runtime.stopAgentComputerUse(agentId));
    await until(() => answers.length === 3, "both pipelined calls get an answer");
    runtime.agentTurnEnded(agentId, "turn-pipelined");
    socket.write(line(PROBE_TOOL));
    await until(() => answers.length === 4, "a call after the stop gets an answer");
    return {
      endedBeforeSecondCall: answers[2]?.includes('"session_ended"') === true,
      worksAfterStop: answers[3]?.includes('"isError":true') === false && answers[3].includes('"ok":true'),
    };
  } finally {
    socket.destroy();
  }
}

async function namedSessionCases(runtime: CuaDriverRuntime, directory: string) {
  const stoppedId = "agent-named";
  const otherId = "agent-other";
  const clients: Client[] = [];
  const connected = async (id: string) => {
    const client = await connectAgent(runtime, id);
    clients.push(client);
    return client;
  };
  const read = { session: "read" };
  const endedByAgent = { session: "ended-by-agent" };
  const work = { session: "work" };
  const stopTurn = async (turn: string, duringTurn?: () => Promise<unknown>) => {
    runtime.agentTurnStarted(stoppedId, turn);
    const running = duringTurn?.();
    if (running) await pause(50);
    await Effect.runPromise(runtime.stopAgentComputerUse(stoppedId));
    await running;
    const refused = await call(stopped, PROBE_TOOL, read);
    runtime.agentTurnEnded(stoppedId, turn);
    return refused;
  };
  const stopped = await connected(stoppedId);
  const other = await connected(otherId);
  const window = await openWindow(directory);
  try {
    const target = window ? await windowTarget(other) : null;
    const press = async (client: Client, tool: string) =>
      target ? call(client, tool, { ...read, ...target, x: 200, y: 200 }) : null;
    const readWindow = async () => (target ? call(stopped, "get_window_state", { ...read, ...target }) : null);

    await call(stopped, "start_session", read);
    await call(stopped, PROBE_TOOL, endedByAgent);
    await call(stopped, "end_session", endedByAgent);
    await call(other, PROBE_TOOL, work);
    await readWindow();
    const held = await press(stopped, "mouse_button_down");
    const otherRecords = await call(other, "start_recording", { ...work, output_dir: join(directory, "other") });
    const refused = await stopTurn("turn-named");
    const otherRecordingAfterStop = await call(other, "get_recording_state", work);
    await call(other, "stop_recording", work);

    const named = await call(stopped, PROBE_TOOL, read);
    const unnamed = await call(stopped, PROBE_TOOL);
    const newName = await call(stopped, PROBE_TOOL, { session: "new" });
    const endedStaysEnded = await call(stopped, PROBE_TOOL, endedByAgent);
    const endedStartsAgain = await call(stopped, "start_session", endedByAgent);
    await readWindow();
    const releasedByStop = await press(stopped, "mouse_button_up");
    const pressedAgain = await press(stopped, "mouse_button_down");
    await press(stopped, "mouse_button_up");

    const ownRecords = await call(stopped, "start_recording", { ...read, output_dir: join(directory, "own") });
    await stopTurn("turn-recording");
    const ownRecordingAfterStop = await call(other, "get_recording_state", work);

    await call(stopped, PROBE_TOOL, read);
    await stopTurn("turn-running-call", readWindow);
    const afterRunningCall = await call(stopped, PROBE_TOOL, read);

    await stopTurn("turn-refused-name");
    await call(stopped, "end_session", endedByAgent);
    await call(stopped, PROBE_TOOL, endedByAgent);
    await stopTurn("turn-after-refused-name");
    const refusedNameStaysEnded = await call(stopped, PROBE_TOOL, endedByAgent);

    const second = await connected(stoppedId);
    const sharedNameRecords = await call(stopped, "start_recording", {
      ...read,
      output_dir: join(directory, "shared-name"),
    });
    const recordingBeforeStop = await call(other, "get_recording_state", work);
    const refusedInSecondProcess = await call(second, PROBE_TOOL, read);
    await stopTurn("turn-two-processes");
    const sharedNameRecordingAfterStop = await call(other, "get_recording_state", work);
    const sharedNameWorks = await call(stopped, PROBE_TOOL, read);

    const pipelinedCalls = await pipelinedCallsCase(runtime, stoppedId, target);

    const borrowed = await call(stopped, PROBE_TOOL, work);
    await call(other, "start_recording", { ...work, output_dir: join(directory, "borrowed") });
    await stopTurn("turn-borrowed-name");
    const otherAfterBorrowedName = await call(other, PROBE_TOOL, work);
    const recordingAfterBorrowedName = await call(other, "get_recording_state", work);
    await call(other, "stop_recording", work);

    const passed = { session: "passed-on" };
    await call(second, PROBE_TOOL, passed);
    await second.close();
    const takenOver = await until(
      async () => (await call(other, PROBE_TOOL, passed)).ok,
      "a closed process frees its name",
    );
    await stopTurn("turn-passed-on-name");
    const otherAfterPassedOnName = await call(other, PROBE_TOOL, passed);

    await stopTurn("turn-new-process");
    await stopped.close();
    const replacement = await connected(stoppedId);
    const inNewProcess = await until(async () => {
      const answer = await call(replacement, PROBE_TOOL, read);
      return answer.ok ? answer : null;
    }, "a new provider process uses the old session name");

    return {
      refusedDuringTheStop: !refused.ok,
      namedSessionWorks: named,
      unnamedSessionWorks: unnamed,
      newNameWorks: newName,
      endedByAgentStaysEnded: !endedStaysEnded.ok,
      endedByAgentStartsAgain: endedStartsAgain.ok,
      heldButton: target
        ? { held: held?.ok, releasedByStop: releasedByStop?.ok === false, pressedAgain: pressedAgain?.ok }
        : "not run: needs Linux",
      otherAgentRecording: { started: otherRecords.ok, keptByStop: otherRecordingAfterStop.text.includes("enabled") },
      ownRecording: { started: ownRecords.ok, endedByStop: ownRecordingAfterStop.text.includes("disabled") },
      worksAfterStopDuringCall: afterRunningCall,
      pipelinedCalls: pipelinedCalls ?? "not run: needs Linux",
      refusedNameStaysEnded: !refusedNameStaysEnded.ok,
      twoProcesses: {
        recording: sharedNameRecords.ok && recordingBeforeStop.text.includes("enabled"),
        refusedInSecond: !refusedInSecondProcess.ok,
        recordingEndedByStop: sharedNameRecordingAfterStop.text.includes("disabled"),
        worksInFirst: sharedNameWorks.ok,
      },
      sameNameOfOtherAgent: {
        refusedForStoppedAgent: !borrowed.ok,
        otherStillWorks: otherAfterBorrowedName,
        otherStillRecords: recordingAfterBorrowedName.text.includes("enabled"),
      },
      nameOfClosedProcess: { takenOver, otherStillWorks: otherAfterPassedOnName },
      worksInNewProcess: inNewProcess.ok,
    };
  } finally {
    window?.kill();
    await Promise.all(clients.map((client) => client.close().catch(() => undefined)));
  }
}

function namedSessionFailures(cases: Awaited<ReturnType<typeof namedSessionCases>>): string[] {
  const {
    heldButton,
    otherAgentRecording,
    ownRecording,
    twoProcesses,
    sameNameOfOtherAgent,
    nameOfClosedProcess,
    pipelinedCalls,
  } = cases;
  return [
    !cases.refusedDuringTheStop && "a named call was not refused during the stop",
    !cases.namedSessionWorks.ok && `the named session stays ended: ${cases.namedSessionWorks.text}`,
    !cases.unnamedSessionWorks.ok && "the unnamed session stays ended",
    !cases.newNameWorks.ok && "a new session name is refused",
    !cases.endedByAgentStaysEnded && "a stop started a session that the agent ended",
    !cases.endedByAgentStartsAgain && "the agent cannot start its ended session again",
    typeof heldButton === "object" &&
      !(heldButton.held && heldButton.releasedByStop && heldButton.pressedAgain) &&
      "a stop did not release the held mouse button",
    !(otherAgentRecording.started && otherAgentRecording.keptByStop) && "a stop ended the other agent's recording",
    !(ownRecording.started && ownRecording.endedByStop) && "a stop did not end the agent's own recording",
    !cases.refusedNameStaysEnded && "a refused call made a stop start a session that the agent ended",
    !(
      twoProcesses.recording &&
      twoProcesses.refusedInSecond &&
      twoProcesses.recordingEndedByStop &&
      twoProcesses.worksInFirst
    ) && "a stop missed a session that a second process of the agent also named",
    !(
      sameNameOfOtherAgent.refusedForStoppedAgent &&
      sameNameOfOtherAgent.otherStillWorks.ok &&
      sameNameOfOtherAgent.otherStillRecords
    ) && "a stop ended the session of another agent with the same name",
    !nameOfClosedProcess.otherStillWorks.ok && "a stop ended a session that another agent took over",
    typeof pipelinedCalls === "object" &&
      !(pipelinedCalls.endedBeforeSecondCall && pipelinedCalls.worksAfterStop) &&
      "a stop during two pipelined calls left the session ended",
    !cases.worksAfterStopDuringCall.ok &&
      `the session stays ended after a stop during a call: ${cases.worksAfterStopDuringCall.text}`,
  ].filter((failure): failure is string => typeof failure === "string");
}

function syntheticWindows(windows: ReadonlyArray<{ pid: number; window: DrivenAgent["window"] }>) {
  return {
    windows: windows.map(({ pid, window }, index) => ({
      window_id: window.id,
      pid,
      app_name: `E2E app ${pid}`,
      title: `E2E window ${window.id}`,
      bounds: window.bounds,
      z_index: index + 1,
      is_on_screen: true,
      on_current_space: true,
    })),
  };
}

const TRAY_LABELS = {
  heading: "Computer Use",
  more: "More agents",
  stopAll: "Stop all Computer Use",
  stop: (name: string) => `Stop ${name}`,
};

function activeDriverSessions(payload: unknown): number {
  if (!isDynamicRecord(payload) || !Array.isArray(payload.sessions)) return 0;
  return payload.sessions.filter(
    (entry) => isDynamicRecord(entry) && entry.client_kind !== "cli" && entry.state === "active",
  ).length;
}

function manySessionsCase() {
  const now = Date.now();
  const placed = Array.from({ length: MANY_SESSIONS }, (_, index) => ({
    pid: 50_000 + index,
    window: {
      id: 90_000 + index,
      bounds: { x: (index % 10) * 200, y: Math.floor(index / 10) * 150, width: 190, height: 140 },
    },
  }));
  const windows = syntheticWindows(placed);
  const sessions = placed.map(({ pid, window }, index) => ({
    agentId: `agent-${index}`,
    lastCallAt: now - index * 10,
    action: { tool: "list_windows", pid, windowId: window.id, at: now - index * 10 },
    pointer: null,
  }));
  const started = performance.now();
  const targets = targetWindow.chooseTargets({ windows, sessions, ownPid: process.pid, previous: new Map(), now });
  return {
    sessions: MANY_SESSIONS,
    outlines: targets.length,
    limit: targetWindow.COMPUTER_USE_HIGHLIGHT_LIMIT,
    chooseMs: Number((performance.now() - started).toFixed(3)),
  };
}

async function main(): Promise<void> {
  if (!existsSync(DRIVER)) throw new Error(`The pinned driver is missing: ${DRIVER}. Run bun install first.`);
  mkdirSync(OUT, { recursive: true });
  const directory = await mkdtemp(join(tmpdir(), "obcu-"));
  const runtime = new CuaDriverRuntime({
    executable: DRIVER,
    endpoint: { kind: "unix-socket", directory: join(directory, "e") },
    stateDirectory: join(directory, "home"),
    supported: true,
    hostBundleId: "run.openbot.computer-use-stop-e2e",
    platform: process.platform,
    drawsCursor: false,
  });
  const reads = new CuaDriverDaemonClient(() => runtime.socketPath());
  const agents: DrivenAgent[] = [];
  try {
    await Effect.runPromise(runtime.start());
    const sessionChanges: number[] = [];
    runtime.onComputerUseSessionsChanged((sessions) => sessionChanges.push(sessions.length));
    const names = new Map([
      ["agent-a", "Agent A"],
      ["agent-b", "Agent B"],
    ]);
    const traySessions = () =>
      runtime
        .computerUseSessions()
        .map((session) => ({ agentId: session.agentId, name: names.get(session.agentId) ?? session.agentId }));
    const trayLabels = (): string[] =>
      computerUseTrayItems(traySessions(), TRAY_LABELS, () => undefined).flatMap((item) =>
        item.label === undefined ? [] : [item.label],
      );
    const trayBeforeStart = trayLabels();

    agents.push(
      await startAgent(runtime, {
        id: "agent-a",
        name: "Agent A",
        pid: 41_001,
        pointer: { x: 200, y: 200 },
        window: { id: 11, bounds: { x: 0, y: 0, width: 800, height: 600 } },
      }),
      await startAgent(runtime, {
        id: "agent-b",
        name: "Agent B",
        pid: 42_002,
        pointer: { x: 1_200, y: 300 },
        window: { id: 22, bounds: { x: 900, y: 0, width: 800, height: 600 } },
      }),
    );
    const [agentA, agentB] = agents;
    if (!agentA || !agentB) throw new Error("The agents did not start.");
    await until(
      () => agents.every((agent) => probes(agent).filter((call) => call.ok).length >= 4),
      "both agents use the driver",
    );
    const driverSessionsWhileBothWork = activeDriverSessions(await Effect.runPromise(reads.sessions()));
    const targets = targetWindow.chooseTargets({
      windows: syntheticWindows(agents),
      sessions: runtime.computerUseSessions(),
      ownPid: process.pid,
      previous: new Map(),
      now: Date.now(),
    });
    const trayWhileBothWork = trayLabels();

    const idleStopAt = performance.now();
    await Effect.runPromise(runtime.stopAgentComputerUse(agentB.id));
    await until(
      () => probes(agentB).filter((call) => call.start >= idleStopAt).length >= CALLS_AFTER_OTHER_TURN_ENDS,
      "Agent B calls after a stop with no running turn",
    );
    const idleStopCalls = probes(agentB).filter((call) => call.start >= idleStopAt);

    runtime.agentTurnStarted(agentA.id, MAIN_THREAD);
    runtime.agentTurnStarted(agentA.id, TASK_THREAD);
    const stopItem = computerUseTrayItems(traySessions(), TRAY_LABELS, (agentId) =>
      Effect.runFork(runtime.stopAgentComputerUse(agentId)),
    ).find((item) => item.type !== "separator" && item.agentId === agentA.id && item.click !== undefined);
    if (!stopItem || stopItem.type === "separator" || !stopItem.click)
      throw new Error("The tray has no stop item for Agent A.");
    const clickedAt = performance.now();
    stopItem.click();
    const refused = await until(
      () => probes(agentA).find((call) => call.start >= clickedAt && !call.ok),
      "Agent A gets a refusal",
    );
    await until(
      async () => activeDriverSessions(await Effect.runPromise(reads.sessions())) === 1,
      "the driver ends Agent A's session",
    );
    const sessionEndedMs = performance.now() - clickedAt;
    const trayAfterStop = trayLabels();
    await pause(WATCH_AFTER_STOP_MS);
    const watched = performance.now();
    const afterStop = (agent: DrivenAgent) =>
      probes(agent).filter((call) => call.start >= clickedAt && call.start < watched);
    const driverSessionsAfterWatch = activeDriverSessions(await Effect.runPromise(reads.sessions()));

    runtime.agentTurnEnded(agentA.id, TASK_THREAD);
    const otherTurnEndedAt = performance.now();
    await until(
      () => probes(agentA).filter((call) => call.start >= otherTurnEndedAt).length >= CALLS_AFTER_OTHER_TURN_ENDS,
      "Agent A calls after its other turn ends",
    );
    const afterOtherTurn = probes(agentA).filter((call) => call.start >= otherTurnEndedAt);

    runtime.agentTurnEnded(agentA.id, MAIN_THREAD);
    const allowedAt = performance.now();
    const resumed = await until(
      () => probes(agentA).find((call) => call.start >= allowedAt && call.ok),
      "Agent A works again after its stopped turn ends",
    );

    const namedSessions = await namedSessionCases(runtime, directory);

    const report = {
      createdAt: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      driver: DRIVER.replace(resolve(import.meta.dirname, ".."), "."),
      concurrentAgents: agents.length,
      driverSessionsWhileBothWork,
      highlight: {
        outlines: targets.length,
        cursors: targets.filter((target) => target.pointer !== null).length,
        manySessions: manySessionsCase(),
      },
      tray: { beforeStart: trayBeforeStart, whileBothWork: trayWhileBothWork, afterStop: trayAfterStop },
      stop: {
        userActions: ["open the tray or menu bar menu", "choose Stop <agent name> under Computer Use"],
        userActionCount: 2,
        stopsTheWholeTurn: false,
        keepsAgentAndThread: true,
        refusedMs: Number((refused.end - clickedAt).toFixed(1)),
        driverSessionEndedMs: Number(sessionEndedMs.toFixed(1)),
        stoppedAgentCallsThatReachedTheDriver: afterStop(agentA).filter((call) => call.ok).length,
        stoppedAgentRefusedCalls: afterStop(agentA).filter((call) => !call.ok).length,
        refusalText: refused.text,
        driverSessionsAfterWatch,
        watchedMs: Math.round(watched - clickedAt),
        otherAgentOkCallsAfterStop: afterStop(agentB).filter((call) => call.ok).length,
        otherAgentFailedCallsAfterStop: afterStop(agentB).filter((call) => !call.ok).length,
        sessionChangeEvents: sessionChanges,
        resumesWhenTheStoppedTurnEnds: Boolean(resumed),
      },
      concurrentTurn: {
        callsAfterOtherTurnEnded: afterOtherTurn.length,
        okCallsAfterOtherTurnEnded: afterOtherTurn.filter((call) => call.ok).length,
        staysStopped: afterOtherTurn.every((call) => !call.ok),
      },
      stopWithNoRunningTurn: {
        calls: idleStopCalls.length,
        refusedCalls: idleStopCalls.filter((call) => !call.ok).length,
        doesNothing: idleStopCalls.every((call) => call.ok),
      },
      namedSessions,
      calls: Object.fromEntries(
        agents.map((agent) => [
          agent.name,
          {
            ok: probes(agent).filter((call) => call.ok).length,
            failed: probes(agent).filter((call) => !call.ok).length,
            failures: [
              ...new Set(
                probes(agent)
                  .filter((call) => !call.ok)
                  .map((call) => call.text),
              ),
            ],
            pointerMoves: agent.calls.length - probes(agent).length,
          },
        ]),
      ),
    };
    const file = join(OUT, "report.json");
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\nWrote ${file}\n`);
    const failures = [
      report.stop.stoppedAgentCallsThatReachedTheDriver > 0 && "a stopped call reached the driver",
      !report.concurrentTurn.staysStopped && "another turn of the agent ended the stop",
      !report.stopWithNoRunningTurn.doesNothing && "a stop with no running turn refused calls",
      report.stop.otherAgentFailedCallsAfterStop > 0 && "the other agent failed after the stop",
      ...namedSessionFailures(namedSessions),
    ].filter((failure): failure is string => typeof failure === "string");
    if (failures.length > 0) throw new Error(`Computer Use stop E2E failed: ${failures.join("; ")}`);
  } finally {
    for (const agent of agents) agent.running = false;
    await Promise.all(agents.map((agent) => agent.loop.catch(() => undefined)));
    await Promise.all(agents.map((agent) => agent.client.close().catch(() => undefined)));
    await Effect.runPromise(reads.close()).catch(() => undefined);
    await Effect.runPromise(runtime.stop()).catch(() => undefined);
    await rm(directory, { recursive: true, force: true });
  }
}

await main();
