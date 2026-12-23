import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { withoutElectronRuntimeFlags } from "./electron-spawn-env";

const speech = process.argv.find((arg) => arg.startsWith("--speech="))?.slice("--speech=".length);
if (!speech) throw new Error("Give a 16 kHz mono 16-bit recording of one sentence: --speech=<file.wav>");
const project = resolve(import.meta.dirname, "..");
const output = join(project, ".openbot-build/meet-noise");
const report = join(output, "report.json");
await rm(report, { force: true });
await mkdir(output, { recursive: true });
const root = await mkdtemp(join(output, "run-"));
try {
  const entry = join(root, "meet.mjs");
  for (const [file, format, path] of [
    ["src/main/voice-transcription-host.ts", "cjs", join(root, "transcribe.cjs")],
    ["scripts/meet-noise-electron.ts", "esm", entry],
  ] as const) {
    execFileSync(
      process.execPath,
      ["build", file, "--target=node", `--format=${format}`, "--external=electron", `--outfile=${path}`],
      { cwd: project, stdio: ["ignore", "ignore", "inherit"] },
    );
  }
  const run = spawnSync(
    join(project, "node_modules/.bin/electron"),
    [
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      entry,
      `--speech=${resolve(speech)}`,
      `--output=${report}`,
    ],
    { cwd: project, env: withoutElectronRuntimeFlags(process.env), stdio: "inherit", timeout: 180000 },
  );
  process.stdout.write(await readFile(report, "utf8"));
  if (run.status !== 0) process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
