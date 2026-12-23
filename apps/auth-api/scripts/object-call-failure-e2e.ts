import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type Unstable_DevWorker, unstable_dev } from "wrangler";
import type { ProbeCalls, ProbeReport, ProbeTake } from "./object-call-failure-worker";

const ROOT = resolve(import.meta.dirname, "../../..");
const APP = join(ROOT, "apps", "auth-api");
const OUT = join(ROOT, ".openbot-build", "object-call-failure");
const ENTRY = join(APP, "scripts", "object-call-failure-worker.ts");
const PRIVATE_PARTS = ["3f1c2a10-1234-4abc-8def-0123456789ab", "owner@example.test", "0123456789abcdef0123"];

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function originalMessage(calls: ProbeCalls): boolean {
  return PRIVATE_PARTS.every((part) => calls.caughtMessage?.includes(part) === true);
}

function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}

interface SentEvent {
  type: string;
  payload: { name: string; profileId?: string; properties: Record<string, string | number | boolean> };
}

async function startWorker(): Promise<Unstable_DevWorker> {
  const work = join(OUT, "probe");
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const config = join(work, "wrangler.jsonc");
  await writeFile(
    config,
    JSON.stringify({
      name: "object-call-failure",
      main: ENTRY,
      compatibility_date: "2026-08-18",
      compatibility_flags: ["nodejs_compat"],
      define: { "import.meta.env.PROD": "false", "import.meta.env.DEV": "true", "import.meta.env.SSR": "true" },
      durable_objects: { bindings: [{ name: "HOST_STATE", class_name: "FailingHostState" }] },
      migrations: [{ tag: "object-call-failure-v1", new_sqlite_classes: ["FailingHostState"] }],
    }),
  );
  return unstable_dev(ENTRY, {
    config,
    persistTo: join(work, "state"),
    local: true,
    logLevel: "error",
    experimental: { disableExperimentalWarning: true },
  });
}

async function probe<A>(worker: Unstable_DevWorker, query: string): Promise<A> {
  const response = await worker.fetch(`http://probe.test/v1/probe?${query}`);
  const text = await response.text();
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(`Probe failed with ${response.status}: ${text.slice(0, 2_000)}`);
  }
  return JSON.parse(text);
}

async function main() {
  const worker = await startWorker();
  try {
    const first = await probe<ProbeCalls>(worker, "op=calls");
    check("a failed object call still reaches the caller with its own error", originalMessage(first), first);
    check("the caller still sees the remote flag of the object error", first.caughtRemote, first);
    check("a call that does not fail passes through unchanged", first.fetchedStatus === 426, first);
    check("the stub id passes through unchanged", first.sameId, first);

    const report = await probe<ProbeReport>(worker, "op=noop");
    check("the next request sends the failures in the background once", report.waitUntilCalls === 1, report);

    const second = await probe<ProbeCalls>(worker, "op=calls");
    check("a later failure still reaches the caller", originalMessage(second), second);
    const early = await probe<ProbeReport>(worker, "op=noop");
    check("no second report is sent in the same minute", early.waitUntilCalls === 0, early);

    const taken = await probe<ProbeTake>(worker, "op=take&intervals=1");
    const sent: SentEvent[] = taken.bodies.map((body) => JSON.parse(body));
    check("the held failures make one event for one group", taken.events === 1 && sent.length === 1, taken);
    const event = sent[0];
    const properties = event?.payload.properties ?? {};
    check(
      "the event names the object, method, failure kind and count",
      event?.type === "track" &&
        event.payload.name === "object_call_failed" &&
        properties.object === "HostState" &&
        properties.method === "readTruth" &&
        properties.kind === "remote" &&
        properties.count === 2,
      event,
    );
    check("the event has no account profile", event !== undefined && event.payload.profileId === undefined, event);
    check(
      "the event has a colo and the minutes of the first and last failure",
      typeof properties.colo === "string" &&
        /^(?:[A-Z]{3}|unknown)$/u.test(properties.colo) &&
        typeof properties.first_minute === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/u.test(properties.first_minute) &&
        typeof properties.last_minute === "string",
      properties,
    );
    check(
      "the event message has no ids, emails or long hex",
      typeof properties.message === "string" &&
        properties.message.includes("<id>") &&
        properties.message.includes("<email>") &&
        PRIVATE_PARTS.every((part) => !JSON.stringify(sent).includes(part)),
      properties.message,
    );
    check(
      "the event has the current schema version",
      properties.event_schema_version === taken.schemaVersion,
      properties.event_schema_version,
    );
    const empty = await probe<ProbeTake>(worker, "op=take&intervals=2");
    check("a report with no new failures sends nothing", empty.events === 0 && empty.bodies.length === 0, empty);
  } finally {
    await worker.stop();
  }
  await mkdir(OUT, { recursive: true });
  const passed = checks.every((entry) => entry.passed);
  await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
  for (const entry of checks) console.log(`${entry.passed ? "ok" : "FAIL"} ${entry.name}`);
  if (!passed) process.exit(1);
}

await main();
