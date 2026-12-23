import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import electron from "electron";
import { withoutElectronRuntimeFlags } from "./electron-spawn-env";

const out = resolve(import.meta.dirname, "../.openbot-build/client-computer-approval-e2e");
await mkdir(out, { recursive: true });
const profile = await mkdtemp(join(out, "profile-"));
const bundle = join(out, "approval.cjs");
try {
  execFileSync(process.execPath, [
    "build",
    join(import.meta.dirname, "client-computer-approval-electron.ts"),
    "--target=node",
    "--format=cjs",
    "--external=electron",
    `--outfile=${bundle}`,
  ]);
  execFileSync(String(electron), [bundle, "--enable-features=OverlayScrollbar", `--user-data-dir=${profile}`], {
    cwd: out,
    env: withoutElectronRuntimeFlags(process.env),
    stdio: "inherit",
    timeout: 45_000,
    killSignal: "SIGKILL",
  });
} finally {
  await rm(profile, { recursive: true, force: true });
}
