import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { CuaDriverActionTap } from "../src/main/cua-driver-action-tap";

const OUT = resolve(import.meta.dirname, "../.openbot-build/computer-use-exe-launch");
const AGENT = "agent-1";
const THREAD = "thread-1";
const ANSWER_LIMIT_MS = 15_000;
const NOTEPAD_PLUS = "C:\\Program Files\\Notepad++\\notepad++.exe";
const STUDIO = "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe";
const NOTES = "C:\\Tools\\Notes\\notes.exe";

interface StartApp {
  shown: string;
  listed?: string;
  file: string | null;
  family?: string;
  failsToStart?: boolean;
}

interface Machine {
  apps: StartApp[];
  programs: string[];
  listApps?: "answers" | "fails" | "hangs";
  hidesPackages?: boolean;
}

interface Check {
  name: string;
  machine: Machine;
  args: DynamicRecord;
  opens: string | undefined;
  before: string;
  launches: number;
  reads: number;
  platform?: NodeJS.Platform;
}

const uwp = (shown: string, listed = shown, family = `${listed.replaceAll(" ", "")}_8wekyb3d8bbwe`): StartApp => ({
  shown,
  listed,
  file: null,
  family,
});
const desktop = (shown: string, file: string, listed = shown): StartApp => ({ shown, file, listed });

const NOTEPAD_FAMILY = "Microsoft.WindowsNotepad_8wekyb3d8bbwe";
const CALCULATOR_FAMILY = "Microsoft.WindowsCalculator_8wekyb3d8bbwe";
const CLASSIC_NOTEPAD = "C:\\Windows\\system32\\notepad.exe";
const PLUS = desktop("Notepad++", NOTEPAD_PLUS);
const SETTINGS = uwp("Settings");

const POLISH: Machine = {
  apps: [uwp("Notatnik", "Notatnik systemu Windows", NOTEPAD_FAMILY), PLUS, uwp("Kalkulator")],
  programs: ["notepad.exe", "calc.exe"],
};
const ENGLISH: Machine = {
  apps: [
    uwp("Notepad", "Windows Notepad", NOTEPAD_FAMILY),
    PLUS,
    uwp("Calculator", "Windows Calculator", CALCULATOR_FAMILY),
  ],
  programs: ["notepad.exe", "calc.exe"],
};
const POLISH_CLASSIC: Machine = {
  apps: [desktop("Notatnik", CLASSIC_NOTEPAD), PLUS, SETTINGS],
  programs: ["notepad.exe"],
};

const CHECKS: Check[] = [
  {
    name: "Polish Windows 11, notepad.exe",
    machine: POLISH,
    args: { name: "notepad.exe" },
    opens: "app:Notatnik",
    before: "app:Notepad++",
    launches: 1,
    reads: 1,
  },
  {
    name: "Polish Windows with the classic Notepad, notepad.exe",
    machine: POLISH_CLASSIC,
    args: { name: "notepad.exe" },
    opens: "program:notepad.exe",
    before: "app:Notepad++",
    launches: 1,
    reads: 1,
  },
  {
    name: "Polish Windows with the classic Notepad, NOTEPAD.EXE keeps the other arguments",
    machine: POLISH_CLASSIC,
    args: { name: "NOTEPAD.EXE", additional_arguments: ["a.txt"], start_minimized: true },
    opens: "program:notepad.exe",
    before: "app:Notepad++",
    launches: 1,
    reads: 1,
  },
  {
    name: "Polish Windows 11, the packaged Notepad does not start",
    machine: { ...POLISH, apps: POLISH.apps.map((app) => ({ ...app, failsToStart: app.family === NOTEPAD_FAMILY })) },
    args: { name: "notepad.exe" },
    opens: undefined,
    before: "app:Notepad++",
    launches: 1,
    reads: 1,
  },
  {
    name: "The list has no packaged apps",
    machine: { ...ENGLISH, hidesPackages: true },
    args: { name: "notepad.exe" },
    opens: "app:Notepad",
    before: "app:Notepad",
    launches: 1,
    reads: 1,
  },
  {
    name: "English Windows 11 with a different calculator, calc.exe",
    machine: { ...ENGLISH, apps: [...ENGLISH.apps, desktop("Calc Pro", "C:\\Pro\\calcpro.exe")] },
    args: { name: "calc.exe" },
    opens: "app:Calculator",
    before: "app:Calc Pro",
    launches: 1,
    reads: 1,
  },
  {
    name: "English Windows 11 with Notepad++, notepad.exe",
    machine: ENGLISH,
    args: { name: "notepad.exe" },
    opens: "app:Notepad",
    before: "app:Notepad",
    launches: 1,
    reads: 1,
  },
  {
    name: "English Windows, calc.exe",
    machine: ENGLISH,
    args: { name: "calc.exe" },
    opens: "app:Calculator",
    before: "app:Calculator",
    launches: 1,
    reads: 1,
  },
  {
    name: "Name without .exe",
    machine: POLISH,
    args: { name: "calc" },
    opens: "program:calc",
    before: "program:calc",
    launches: 1,
    reads: 0,
  },
  {
    name: "Explicit path",
    machine: POLISH,
    args: { name: "notepad.exe", path: NOTEPAD_PLUS },
    opens: `program:${NOTEPAD_PLUS.toLowerCase()}`,
    before: `program:${NOTEPAD_PLUS.toLowerCase()}`,
    launches: 1,
    reads: 0,
  },
  {
    name: "Shortcut with another file name, Windows does not know obs.exe",
    machine: { apps: [desktop("OBS Studio", STUDIO)], programs: [] },
    args: { name: "obs.exe" },
    opens: "app:OBS Studio",
    before: "app:OBS Studio",
    launches: 2,
    reads: 1,
  },
  {
    name: "Own shortcut has the plain name, the Start menu shows another name",
    machine: {
      apps: [desktop("Notatki", NOTES, "Notes"), desktop("Notes Pro", "C:\\Pro\\pro.exe")],
      programs: [],
    },
    args: { name: "notes.exe" },
    opens: `program:${NOTES.toLowerCase()}`,
    before: "app:Notes Pro",
    launches: 1,
    reads: 1,
  },
  {
    name: "The app list fails",
    machine: { ...POLISH, listApps: "fails" },
    args: { name: "notepad.exe" },
    opens: "app:Notepad++",
    before: "app:Notepad++",
    launches: 1,
    reads: 1,
  },
  {
    name: "The app list does not answer",
    machine: { ...POLISH, listApps: "hangs" },
    args: { name: "notepad.exe" },
    opens: "app:Notepad++",
    before: "app:Notepad++",
    launches: 1,
    reads: 1,
  },
  {
    name: "Not Windows",
    machine: POLISH,
    args: { name: "notepad.exe" },
    opens: "app:Notepad++",
    before: "app:Notepad++",
    launches: 1,
    reads: 0,
    platform: "linux",
  },
];

class FakeDriver {
  readonly launches: DynamicRecord[] = [];
  reads = 0;
  server: Server | null = null;
  readonly #machine: Machine;

  constructor(machine: Machine) {
    this.#machine = machine;
  }

  async listen(path: string): Promise<void> {
    const server = createServer((socket) => {
      socket.on("error", () => undefined);
      createInterface({ input: socket }).on("line", (line) => {
        const answer = this.#answer(JSON.parse(line));
        if (answer) socket.write(`${JSON.stringify(answer)}\n`);
      });
    });
    this.server = server;
    await new Promise<void>((done) => server.listen(path, done));
  }

  #answer(request: DynamicRecord): DynamicRecord | null {
    if (request.method !== "call") return { ok: true, result: {} };
    const args = isDynamicRecord(request.args) ? request.args : {};
    if (request.name === "list_apps") return this.#list();
    if (request.name === "launch_app") return this.#launch(args);
    return result(`answer of ${String(request.name)}`, { tool: request.name });
  }

  #list(): DynamicRecord | null {
    this.reads += 1;
    if (this.#machine.listApps === "hangs") return null;
    if (this.#machine.listApps === "fails") return { ok: false, error: "no apps" };
    const shown = this.#machine.apps.filter((app) => app.file !== null || !this.#machine.hidesPackages);
    const installed = shown.map((app) => ({
      pid: 0,
      name: app.listed ?? app.shown,
      kind: app.file ? "desktop" : "uwp",
      bundle_id: app.file ?? app.family,
      launch_path: app.file ?? `shell:appsFolder\\${app.family}!App`,
    }));
    const running = { pid: 7, name: "notepad-helper.exe", kind: "desktop", bundle_id: null, launch_path: null };
    return result("apps", { apps: [running, ...installed] });
  }

  #launch(args: DynamicRecord): DynamicRecord {
    this.launches.push(args);
    const exact = args.launch_path ?? args.path;
    if (typeof exact === "string") return this.#start(exact, args.launch_path !== undefined);
    if (typeof args.aumid === "string") return this.#activate(args.aumid);
    const query = String(args.name).trim().toLowerCase();
    const stem = query.endsWith(".exe") ? query.slice(0, -4) : query;
    const { apps } = this.#machine;
    const named = apps.find((app) => app.shown.toLowerCase() === stem);
    const guess = apps
      .filter((app) => app.shown.toLowerCase().startsWith(stem))
      .sort((left, right) => left.shown.length - right.shown.length)[0];
    const app = named ?? guess;
    return app ? launched(`app:${app.shown}`) : this.#start(query, true);
  }

  #activate(aumid: string): DynamicRecord {
    const app = this.#machine.apps.find((candidate) => `${candidate.family}!App` === aumid);
    if (app && !app.failsToStart) return launched(`app:${app.shown}`);
    const text = `Failed to activate packaged app ${JSON.stringify(aumid)}`;
    return { ok: true, result: { isError: true, content: [{ type: "text", text }] } };
  }

  #start(target: string, known: boolean): DynamicRecord {
    const file = target.toLowerCase();
    if (known || file.includes("\\") || this.#machine.programs.includes(file)) return launched(`program:${file}`);
    return { ok: true, result: { isError: true, content: [{ type: "text", text: "Failed to launch: not found" }] } };
  }
}

function result(text: string, structuredContent: DynamicRecord): DynamicRecord {
  return { ok: true, result: { content: [{ type: "text", text }], structuredContent } };
}

function launched(name: string): DynamicRecord {
  return result(`Launched ${name}`, { pid: 42, name, windows: [] });
}

class Rig {
  readonly driver: FakeDriver;
  readonly tap: CuaDriverActionTap;
  readonly #folder: string;

  constructor(folder: string, machine: Machine, platform: NodeJS.Platform) {
    this.#folder = folder;
    this.driver = new FakeDriver(machine);
    this.tap = new CuaDriverActionTap(Date.now, undefined, null, false, platform);
  }

  async start(): Promise<void> {
    const upstream = join(this.#folder, "driver.sock");
    await this.driver.listen(upstream);
    const agentAddress = (agentId: string) => join(this.#folder, `${agentId}.sock`);
    await Effect.runPromise(this.tap.listen({ upstream, tap: join(this.#folder, "tap.sock"), agentAddress }));
  }

  send(calls: readonly { name: string; args: DynamicRecord }[]): Promise<DynamicRecord[]> {
    const address = this.tap.addressFor(AGENT);
    assert.ok(address, "The tap gives the agent an address.");
    return new Promise((done, fail) => {
      const answers: DynamicRecord[] = [];
      const socket = connect(address);
      const limit = setTimeout(() => fail(new Error(`${answers.length} of ${calls.length} answers`)), ANSWER_LIMIT_MS);
      socket.on("error", fail);
      createInterface({ input: socket }).on("line", (line) => {
        answers.push(JSON.parse(line));
        if (answers.length < calls.length) return;
        clearTimeout(limit);
        socket.destroy();
        done(answers);
      });
      for (const call of calls) socket.write(`${JSON.stringify({ method: "call", session_id: "s1", ...call })}\n`);
    });
  }

  async stop(): Promise<void> {
    await Effect.runPromise(this.tap.close());
    this.driver.server?.close();
  }
}

async function withRig<T>(
  machine: Machine,
  platform: NodeJS.Platform,
  run: (rig: Rig, folder: string) => Promise<T>,
): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "openbot-exe-"));
  const rig = new Rig(folder, machine, platform);
  try {
    await rig.start();
    return await run(rig, folder);
  } finally {
    await rig.stop();
    await rm(folder, { recursive: true, force: true });
  }
}

function structured(answer: DynamicRecord | undefined): DynamicRecord {
  const value = answer && isDynamicRecord(answer.result) ? answer.result.structuredContent : null;
  return isDynamicRecord(value) ? value : {};
}

async function runCheck(check: Check): Promise<DynamicRecord> {
  const calls = [
    { name: "launch_app", args: check.args },
    { name: "list_windows", args: {} },
  ];
  const before = await withRig({ ...check.machine, listApps: "answers" }, "linux", (rig) => rig.send(calls));
  return withRig(check.machine, check.platform ?? "win32", async (rig) => {
    const answers = await rig.send(calls);
    const sent = rig.driver.launches[0] ?? {};
    const { name: _name, path: _path, ...rest } = check.args;
    assert.equal(structured(before[0]).name, check.before, `${check.name}: before`);
    assert.equal(structured(answers[0]).name, check.opens, `${check.name}: opens`);
    assert.equal(structured(answers[1]).tool, "list_windows", `${check.name}: the next answer stays in order`);
    assert.equal(rig.driver.launches.length, check.launches, `${check.name}: launches`);
    assert.equal(rig.driver.reads, check.reads, `${check.name}: app list reads`);
    for (const [key, value] of Object.entries(rest)) assert.deepEqual(sent[key], value, `${check.name}: ${key}`);
    return {
      check: check.name,
      before: check.before,
      after: check.opens ?? "error, nothing opens",
      sent: rig.driver.launches,
    };
  });
}

function stopDuringCheck(): Promise<DynamicRecord> {
  return withRig({ ...POLISH, listApps: "hangs" }, "win32", async (rig) => {
    rig.tap.turnStarted(AGENT, THREAD);
    const pending = rig.send([
      { name: "launch_app", args: { name: "notepad.exe" } },
      { name: "list_windows", args: {} },
    ]);
    while (rig.driver.reads === 0) await new Promise((done) => setImmediate(done));
    await Effect.runPromise(rig.tap.stopAgent(AGENT));
    const outcome = await pending.then(
      (answers) => answers.map((answer) => answer.ok),
      () => "closed",
    );
    assert.equal(rig.driver.launches.length, 0, "A stopped agent launches nothing.");
    return { check: "Stop during the app list read", outcome, launches: 0 };
  });
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const results = await Promise.all([...CHECKS.map(runCheck), stopDuringCheck()]);
  const report = join(OUT, "report.json");
  writeFileSync(report, `${JSON.stringify({ passed: true, results }, null, 2)}\n`);
  process.stdout.write(`${results.length} checks passed. Report: ${report}\n`);
}

await main();
