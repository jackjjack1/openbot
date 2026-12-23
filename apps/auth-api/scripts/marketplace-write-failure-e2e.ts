import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { unstable_dev } from "wrangler";
import type { MarketplaceWriteFailureCheck } from "./marketplace-write-failure-worker";

const run = promisify(execFile);
const APP = resolve(import.meta.dirname, "..");
const ROOT = resolve(APP, "../..");
const OUT = join(ROOT, ".openbot-build", "marketplace-write-failure");
const WRANGLER = join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "wrangler.cmd" : "wrangler");
const PROBE_WORKER = join(APP, "scripts", "marketplace-write-failure-worker.ts");
const DATABASES = [
  { binding: "DB", database_name: "openbot-auth", migrations: "migrations" },
  { binding: "APPS_DB", database_name: "openbot-apps", migrations: "migrations-apps" },
];

function isCheck(value: unknown): value is MarketplaceWriteFailureCheck {
  return isDynamicRecord(value) && typeof value.name === "string" && typeof value.passed === "boolean";
}

const work = join(OUT, "probe");
await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });
const state = join(work, "state");
const config = join(work, "wrangler.jsonc");
await writeFile(
  config,
  JSON.stringify({
    name: "marketplace-write-failure-e2e",
    main: PROBE_WORKER,
    compatibility_date: "2026-08-18",
    compatibility_flags: ["nodejs_compat"],
    d1_databases: DATABASES.map(({ binding, database_name, migrations }) => ({
      binding,
      database_name,
      database_id: `marketplace-write-failure-${binding.toLowerCase()}`,
      migrations_dir: join(APP, migrations),
    })),
    r2_buckets: [{ binding: "SKILLS", bucket_name: "marketplace-write-failure-skills" }],
  }),
);
for (const { database_name } of DATABASES)
  await run(WRANGLER, ["d1", "migrations", "apply", database_name, "--local", "--persist-to", state, "-c", config], {
    cwd: work,
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    maxBuffer: 64 * 1024 * 1024,
  });
const worker = await unstable_dev(PROBE_WORKER, {
  config,
  persistTo: state,
  local: true,
  logLevel: "error",
  experimental: { disableExperimentalWarning: true },
});
let checks: MarketplaceWriteFailureCheck[] = [];
try {
  const response = await worker.fetch("http://probe/__probe");
  if (!response.ok) throw new Error(await response.text());
  const body = await response.json();
  checks = Array.isArray(body) ? body.filter(isCheck) : [];
} finally {
  await worker.stop();
}

const passed = checks.length > 0 && checks.every((entry) => entry.passed);
await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
for (const entry of checks)
  console.log(
    `${entry.passed ? "ok  " : "FAIL"} ${entry.name}${entry.passed ? "" : ` ${JSON.stringify(entry.detail)}`}`,
  );
if (!passed) process.exit(1);
