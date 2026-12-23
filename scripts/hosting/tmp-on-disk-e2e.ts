import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createOpenBotLogger } from "@openbot/logging";

const NAME = "tmp-on-disk-e2e";
const logger = createOpenBotLogger(NAME);
const HOSTING = import.meta.dirname;
const REPORT_DIRECTORY = join(process.cwd(), ".openbot-build", NAME);
const REMOTE = `/var/tmp/openbot-${NAME}`;
const MARKER = `/tmp/openbot-${NAME}-marker`;
const LARGE_FILE = `/tmp/openbot-${NAME}-large`;
const LARGE_FILE_MB = 512;
const COMMAND_DEADLINE_MS = 180_000;
const BOOT_DEADLINE_MS = 300_000;
const START_DEADLINE_MS = 120_000;
const POLL_MS = 3_000;
const SSH_OPTIONS = [
  "-o",
  "BatchMode=yes",
  "-o",
  "ConnectTimeout=8",
  "-o",
  "ServerAliveInterval=5",
  "-o",
  "ServerAliveCountMax=2",
  "-o",
  "ControlMaster=auto",
  "-o",
  `ControlPath=/tmp/openbot-${NAME}-${process.pid}`,
  "-o",
  "ControlPersist=60",
];
const UNIT = "/etc/systemd/system/openbot.service";

interface Check {
  name: string;
  expected: string;
  actual: string;
  pass: boolean;
}

interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

interface Options {
  host: string;
  knownHosts: string | undefined;
}

type Expect = (name: string, actual: string, expected: string) => void;

const options = parseOptions(process.argv.slice(2));

async function main(): Promise<void> {
  const checks: Check[] = [];
  const expect: Expect = (name, actual, expected) => {
    checks.push({ name, expected, actual, pass: actual === expected });
  };
  let error: string | undefined;
  try {
    await runSteps(expect);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  await ssh(`rm -rf ${REMOTE} ${MARKER} ${LARGE_FILE}`).catch(() => undefined);
  const failed = checks.filter((check) => !check.pass);
  await mkdir(REPORT_DIRECTORY, { recursive: true });
  const reportPath = join(REPORT_DIRECTORY, "report.json");
  const report = { at: new Date().toISOString(), error, failed: failed.length, checks };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  for (const check of failed) logger.error("A check failed.", { ...check });
  if (error) logger.error("The test stopped.", { error });
  logger.info("Wrote the report.", { reportPath, checks: checks.length, failed: failed.length });
  if (failed.length > 0 || error) process.exitCode = 1;
}

async function runSteps(expect: Expect): Promise<void> {
  await sshOk("test -x /opt/OpenBot/app/openbot && test -f /usr/lib/systemd/system/tmp.mount");
  if ((await tmpFileSystem()) !== "tmpfs") {
    await sshOk("systemctl unmask --quiet tmp.mount");
    await reboot();
  }
  expect("before: /tmp is in the memory", await tmpFileSystem(), "tmpfs");
  expect("before: a file in /tmp uses the memory", await largeFileUsesMemory(), "true");
  const failedBefore = await failedUnits();

  await upload("openbot-hosted-update", await readFile(join(HOSTING, "openbot-hosted-update"), "utf8"));
  await sshOk(`echo kept >${MARKER}`);
  const first = await hourlyCheck();
  expect("first check: exit code", String(first.code), "0");
  expect("first check: masks tmp.mount", await maskTarget(), "/dev/null");
  expect("first check: /tmp does not change before the boot", await tmpFileSystem(), "tmpfs");
  expect("first check: the files in /tmp stay", (await ssh(`cat ${MARKER}`)).stdout.trim(), "kept");
  const second = await hourlyCheck();
  expect("second check: exit code", String(second.code), "0");
  expect("second check: changes nothing", String(second.stdout.includes("/tmp")), "false");

  const serviceUnit = await readFile(join(HOSTING, "openbot.service"), "utf8");
  await upload("openbot.service", serviceUnit);
  await sshOk(
    `sed "s/@SERVICE_USER@/$(cat /opt/OpenBot/hosted/service-user)/g" ${REMOTE}/openbot.service >${UNIT} && systemctl daemon-reload && systemctl restart openbot.service`,
  );
  await waitForOpenBot();
  expect("restart: OpenBot uses the disk for its temporary files", await openBotTemporaryFolder(), "/var/tmp");
  expect("restart: the display works", await displayWorks(), "true");

  await reboot();
  await waitForOpenBot();
  expect("boot: /tmp is on the disk of the system", await tmpFileSystem(), await rootFileSystem());
  expect("boot: the mode of /tmp", (await sshOk("stat -c '%a %U' /tmp")).trim(), "1777 root");
  expect("boot: a file in /tmp does not use the memory", await largeFileUsesMemory(), "false");
  expect("boot: OpenBot uses the disk for its temporary files", await openBotTemporaryFolder(), "/var/tmp");
  expect("boot: the display works", await displayWorks(), "true");
  const failedAfter = (await failedUnits()).filter((unit) => !failedBefore.includes(unit));
  expect("boot: no new unit fails", failedAfter.join(","), "");
  const third = await hourlyCheck();
  expect("check after the boot: exit code", String(third.code), "0");
  expect("check after the boot: changes nothing", String(third.stdout.includes("/tmp")), "false");
}

function hourlyCheck(): Promise<CommandResult> {
  return ssh(
    `set -euo pipefail; source ${REMOTE}/openbot-hosted-update; STAGE_STAMP=${REMOTE}/staged; stage() { :; }; check`,
  );
}

async function largeFileUsesMemory(): Promise<string> {
  const output = await sshOk(
    `shmem() { sed -n 's/^Shmem: *\\([0-9]*\\) kB/\\1/p' /proc/meminfo; }; before=$(shmem); head -c ${LARGE_FILE_MB}M /dev/urandom >${LARGE_FILE}; echo $((($(shmem) - before) / 1024)); rm -f ${LARGE_FILE}`,
  );
  return String(Number(output.trim()) > LARGE_FILE_MB / 2);
}

async function tmpFileSystem(): Promise<string> {
  return (await sshOk("findmnt -n -o FSTYPE --target /tmp")).trim();
}

async function rootFileSystem(): Promise<string> {
  return (await sshOk("findmnt -n -o FSTYPE /")).trim();
}

async function maskTarget(): Promise<string> {
  return (await ssh("readlink /etc/systemd/system/tmp.mount")).stdout.trim();
}

async function failedUnits(): Promise<string[]> {
  const output = await sshOk("systemctl list-units --failed --plain --no-legend | cut -d' ' -f1");
  return output.trim().split("\n").filter(Boolean);
}

async function openBotChildValues(name: string): Promise<string[]> {
  const output = await sshOk(
    `group=/sys/fs/cgroup$(systemctl show --property=ControlGroup --value openbot.service); for pid in $(find "$group" -name cgroup.procs -exec cat {} +); do [ "$(cat /proc/$pid/comm 2>/dev/null)" != openbot ] || continue; tr '\\0' '\\n' </proc/$pid/environ 2>/dev/null | sed -n 's/^${name}=//p'; done | sort -u`,
  );
  return output.trim().split("\n").filter(Boolean);
}

async function openBotTemporaryFolder(): Promise<string> {
  return (await openBotChildValues("TMPDIR")).join(",");
}

async function displayWorks(): Promise<string> {
  const displays = await openBotChildValues("DISPLAY");
  if (displays.length === 0) return "no display";
  const sockets = displays.map((display) => `test -S /tmp/.X11-unix/X${Number.parseInt(display.slice(1), 10)}`);
  return String((await ssh(sockets.join(" && "))).code === 0);
}

async function waitForOpenBot(): Promise<void> {
  const deadline = Date.now() + START_DEADLINE_MS;
  while (Date.now() < deadline) {
    const state = await ssh(
      "systemctl is-active --quiet openbot.service && pgrep -x openbot >/dev/null && test -s /run/openbot/openbot.pid",
    );
    if (state.code === 0) return;
    await delay(POLL_MS);
  }
  throw new Error("OpenBot did not start.");
}

async function reboot(): Promise<void> {
  const before = await bootId();
  await sshOk("systemd-run --quiet --on-active=2 systemctl reboot");
  const deadline = Date.now() + BOOT_DEADLINE_MS;
  while (Date.now() < deadline) {
    await delay(POLL_MS);
    const now = await bootId().catch(() => "");
    if (now !== "" && now !== before) {
      await ssh("systemctl is-system-running --wait >/dev/null");
      return;
    }
  }
  throw new Error("The machine did not start again.");
}

async function bootId(): Promise<string> {
  return (await sshOk("cat /proc/sys/kernel/random/boot_id")).trim();
}

async function upload(name: string, content: string): Promise<void> {
  const result = await ssh(`install -d -m 0700 ${REMOTE} && cat >${REMOTE}/${name}`, content);
  if (result.code !== 0) throw new Error(`The upload of ${name} failed: ${result.stderr.slice(-500)}`);
}

async function sshOk(script: string): Promise<string> {
  const result = await ssh(script);
  if (result.code !== 0) throw new Error(`A remote command failed: ${result.stderr.slice(-500)}`);
  return result.stdout;
}

function ssh(script: string, input = ""): Promise<CommandResult> {
  const args = [...SSH_OPTIONS];
  if (options.knownHosts) args.push("-o", `UserKnownHostsFile=${options.knownHosts}`);
  return new Promise((resolve, reject) => {
    const child = spawn("ssh", [...args, options.host, "bash", "-c", shellQuote(script)], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), COMMAND_DEADLINE_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.stdin.on("error", () => undefined);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function parseOptions(args: readonly string[]): Options {
  const host = args.find((arg) => !arg.startsWith("--"));
  if (!host || !/^root@[A-Za-z0-9.:-]+$/u.test(host) || !args.includes("--reboot")) {
    throw new Error(
      "usage: bun scripts/hosting/tmp-on-disk-e2e.ts root@<test machine> --reboot [--known-hosts=<file>]",
    );
  }
  const prefix = "--known-hosts=";
  return { host, knownHosts: args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) };
}

await main();
