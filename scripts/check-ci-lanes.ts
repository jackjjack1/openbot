import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { z } from "zod";

const ROOT = resolve(import.meta.dirname, "..");
const PROVIDER_AGENTS = "scripts/provider-fakes/agents";
const TRANSLATIONS = /^packages\/i18n\/src\/messages\//u;
const LANES = {
  browser: ["scripts/browser-smoke.ts", "scripts/browser-smoke-electron.ts"],
  provider: [
    "scripts/provider-conformance-e2e.ts",
    "scripts/provider-transcript-replay-e2e.ts",
    ...readdirSync(join(ROOT, PROVIDER_AGENTS)).map((file) => `${PROVIDER_AGENTS}/${file}`),
  ],
  remote: ["scripts/signal-security-e2e.ts", "remote/api/src/index.ts"],
  api_tests: [
    ...testFiles("apps/auth-api/test"),
    "apps/auth-api/scripts/billing-snapshot-e2e.ts",
    "apps/auth-api/scripts/credits-e2e.ts",
    "apps/auth-api/scripts/session-ticket-replica-e2e.ts",
    "apps/auth-api/scripts/access-token-revoke-e2e.ts",
    "apps/auth-api/scripts/access-token-revoke-worker.ts",
    "scripts/account-deletion-e2e.ts",
    "scripts/cloudflare-objects-e2e.ts",
  ],
  mobile_charts: ["scripts/mobile-chart-view-e2e.ts"],
  mobile_ota: [
    "apps/mobile-updates/scripts/mobile-ota-e2e.ts",
    "scripts/mobile-ota.ts",
    "scripts/mobile-ota-release-notes-e2e.ts",
    "scripts/mobile-ota-release-notes.ts",
    "scripts/mobile-release-announcement-e2e.ts",
    "scripts/check-release-notes.ts",
    "scripts/discord-mobile-release-announcement.ts",
    "scripts/prepare-release.ts",
    "scripts/publish-mobile-release.ts",
  ],
};
const EXTERNALS = [
  "electron",
  "chromium-bidi",
  "chromium-bidi/*",
  "cloudflare:*",
  "vitest",
  "wrangler",
  "vite",
  "@solidjs/vite-plugin",
];
const metafileSchema = z.object({ inputs: z.record(z.string(), z.unknown()) });
const logger = createOpenBotLogger("check-ci-lanes");

function testFiles(folder: string): string[] {
  return readdirSync(join(ROOT, folder))
    .filter((file) => file.endsWith(".test.ts"))
    .map((file) => `${folder}/${file}`);
}

function loadedFiles(entries: readonly string[]): string[] {
  const output = mkdtempSync(join(tmpdir(), "openbot-ci-lanes-"));
  try {
    const metafile = join(output, "meta.json");
    const externals = EXTERNALS.map((name) => `--external=${name}`);
    const build = spawnSync(
      process.execPath,
      ["build", ...entries, "--target=bun", `--outdir=${output}`, `--metafile=${metafile}`, ...externals],
      { cwd: ROOT, encoding: "utf8" },
    );
    if (build.status !== 0) throw new Error(`Could not read the imports of ${entries.join(", ")}: ${build.stderr}`);
    return Object.keys(metafileSchema.parse(JSON.parse(readFileSync(metafile, "utf8"))).inputs)
      .map((file) => relative(ROOT, resolve(ROOT, file)))
      .filter((file) => !file.startsWith("..") && !file.includes("node_modules/"));
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}

const workflow = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
let missing = 0;
for (const [lane, entries] of Object.entries(LANES)) {
  const pattern = new RegExp(`lane_only ${lane} '([^']+)'`, "u").exec(workflow)?.[1];
  if (!pattern) throw new Error(`ci.yml has no lane_only pattern for ${lane}.`);
  const files = loadedFiles(entries);
  const outside = files.filter((file) => !new RegExp(pattern, "u").test(file) && !TRANSLATIONS.test(file));
  missing += outside.length;
  if (outside.length > 0) logger.error(`Add these files to the "${lane}" lane in ci.yml:\n  ${outside.join("\n  ")}`);
  else logger.info(`The "${lane}" lane covers the ${files.length} files that its tests load.`);
}
if (missing > 0) process.exitCode = 1;
