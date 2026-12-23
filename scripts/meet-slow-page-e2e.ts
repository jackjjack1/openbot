import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { withoutElectronRuntimeFlags } from "./electron-spawn-env";

const pageCount = 5;
const project = resolve(import.meta.dirname, "..");
const output = join(project, ".openbot-build/meet-slow-page");
const electron = join(project, "node_modules/.bin/electron");
await mkdir(output, { recursive: true });

function run(command: string, args: string[]) {
  return new Promise<number | null>((done, fail) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "ignore", "inherit"],
      env: withoutElectronRuntimeFlags(process.env),
      timeout: 180000,
    });
    child.once("error", fail);
    child.once("exit", done);
  });
}

async function runPage(page: number) {
  const root = await mkdtemp(join(output, "run-"));
  try {
    const entry = join(root, "meet.mjs");
    const report = join(root, "result.json");
    const built = await run(process.execPath, [
      "build",
      join(import.meta.dirname, "meet-slow-page-electron.ts"),
      "--target=node",
      "--format=esm",
      "--external=electron",
      `--outfile=${entry}`,
    ]);
    if (built !== 0) throw new Error("Unable to build the slow Meet page test.");
    await run(electron, [
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      entry,
      `--page=${page}`,
      `--output=${report}`,
    ]);
    const result: { passed: boolean } = JSON.parse(await readFile(report, "utf8"));
    return result;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const results = await Promise.all(Array.from({ length: pageCount }, (_, page) => runPage(page)));
await writeFile(join(output, "report.json"), `${JSON.stringify(results, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
if (!results.every((result) => result.passed)) process.exitCode = 1;
