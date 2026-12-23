import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { BACKEND_TEAM_ROLE_ID } from "../apps/auth-api/src/server/hosted-pool-alert";
import { operatorEnvironment } from "./pool-operator/environment";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build", "pool-operator-e2e");
const RUNNER = join(ROOT, "scripts", "pool-operator", "run-moves.sh");

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.test", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  }).trim();
}

async function freePort() {
  const server = createServer();
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const address = server.address();
  await new Promise((closed) => server.close(closed));
  if (address === null || typeof address === "string") throw new Error("There is no free port.");
  return address.port;
}

async function checkKeyList() {
  const work = realpathSync(mkdtempSync(join(tmpdir(), "openbot-pool-keys-")));
  const [rootHome, etc, state] = [join(work, "root"), join(work, "etc"), join(work, "state")];
  const keygen = (file: string) => execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", file]);
  for (const folder of [join(rootHome, ".ssh"), etc, join(state, ".ssh")]) mkdirSync(folder, { recursive: true });
  const hostKey = join(etc, "ssh_host_ed25519_key");
  const operatorKey = join(state, ".ssh", "id_ed25519");
  keygen(hostKey);
  keygen(operatorKey);
  const listed = "ssh-ed25519 AAAAoperator person";
  const other = "ssh-ed25519 AAAAother someone";
  const keys2 = join(rootHome, ".ssh", "authorized_keys2");
  writeFileSync(join(rootHome, ".ssh", "authorized_keys"), `${listed}\n`);
  writeFileSync(keys2, `${other}\n`);
  const setup = readFileSync(join(ROOT, "scripts/pool-operator/setup.sh"), "utf8")
    .replace(/\nmain\n$/u, "\n")
    .replaceAll("/root/.ssh", join(rootHome, ".ssh"))
    .replaceAll("/etc/ssh/", `${etc}/`)
    .replace("STATE=/var/lib/openbot-pool-operator", `STATE=${state}`);
  const script = `${setup}\nas_operator() { "$@"; }\nallow_key_list\nallow_key_list\n`;
  execFileSync("bash", ["-c", script], { stdio: ["ignore", "ignore", "inherit"] });
  const pool = `${readFileSync(`${operatorKey}.pub`, "utf8").split(" ").slice(0, 2).join(" ")} pool-operator`;
  const lines = readFileSync(keys2, "utf8").trim().split("\n");
  check(
    "two setups keep the other keys and write one line for the pool operator",
    lines.length === 2 && lines[0] === other && lines[1]?.startsWith("restrict,command=") === true,
    lines,
  );
  const publicKey = readFileSync(`${operatorKey}.pub`, "utf8");
  const rootFiles = () =>
    [keys2, join(rootHome, ".ssh", "pool-operator-keys")].map((file) => readFileSync(file, "utf8"));
  const before = rootFiles();
  const refused = [`${publicKey}${publicKey}`, `command="id" ${publicKey}`, "ssh-ed25519 AAAA", ""].map((planted) => {
    writeFileSync(`${operatorKey}.pub`, planted);
    return spawnSync("bash", ["-c", script], { stdio: "ignore" }).status;
  });
  writeFileSync(`${operatorKey}.pub`, publicKey);
  check(
    "a changed public key file stops the setup and changes no key list",
    refused.every((code) => code === 1) && isDeepStrictEqual(rootFiles(), before),
    refused,
  );

  const source = join(work, "source");
  const planted = join(state, "checkout", "scripts", "pool-operator");
  const units = join(work, "units");
  for (const folder of [join(source, "scripts/pool-operator"), planted, units]) mkdirSync(folder, { recursive: true });
  const names = ["openbot-pool-moves.service", "openbot-pool-moves.timer"];
  for (const name of names) {
    writeFileSync(join(source, "scripts/pool-operator", name), `main ${name}\n`);
    writeFileSync(join(planted, name), "[Service]\nUser=root\n");
  }
  git(source, "init", "--initial-branch=main");
  git(source, "add", ".");
  git(source, "commit", "-m", "units");
  const unitSetup = setup
    .replace(/^readonly REPOSITORY=.*$/mu, `readonly REPOSITORY=file://${source}`)
    .replace("UNITS=/etc/systemd/system", `UNITS=${units}`);
  execFileSync("bash", ["-c", `${unitSetup}\nsystemctl() { :; }\ninstall_units\n`], { stdio: "ignore" });
  const installed = names.map((name) => readFileSync(join(units, name), "utf8"));
  check(
    "the units come from main and not from the checkout of the job",
    isDeepStrictEqual(
      installed,
      names.map((name) => `main ${name}\n`),
    ),
    installed,
  );

  const port = await freePort();
  const config = join(etc, "sshd_config");
  writeFileSync(
    config,
    `Port ${port}
ListenAddress 127.0.0.1
HostKey ${hostKey}
AuthorizedKeysFile ${join(rootHome, ".ssh", "authorized_keys")} ${keys2}
PidFile none
StrictModes no
UsePAM no
PasswordAuthentication no
KbdInteractiveAuthentication no
`,
  );
  const sshd = spawn("/usr/sbin/sshd", ["-D", "-e", "-f", config], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    await new Promise<void>((ready, fail) => {
      let output = "";
      sshd.stderr.on("data", (chunk) => {
        output += chunk;
        if (output.includes("Server listening")) ready();
      });
      sshd.once("error", fail);
      sshd.once("exit", () => fail(new Error(`sshd stopped: ${output}`)));
    });
    const sign = (command: string) =>
      execFileSync(
        "ssh",
        [
          ...["-F", "/dev/null", "-i", operatorKey, "-p", String(port)],
          ...["IdentitiesOnly=yes", "BatchMode=yes", "HostKeyAlias=localhost", "StrictHostKeyChecking=yes"].flatMap(
            (option) => ["-o", option],
          ),
          ...["-o", `UserKnownHostsFile=${join(state, ".ssh", "known_hosts")}`, "127.0.0.1", command],
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15_000 },
      );
    const list = `${listed}\n${pool}\n`;
    const proof = join(work, "proof");
    const answers = [sign("cat the-list"), sign(`touch ${proof}`)];
    check(
      "the key of the pool operator reads the operator list and runs no other command",
      answers.every((answer) => answer === list) && !existsSync(proof),
      answers,
    );
  } finally {
    sshd.kill();
    rmSync(work, { recursive: true, force: true });
  }
}

async function run() {
  const work = mkdtempSync(join(tmpdir(), "openbot-pool-operator-"));
  const alerts: string[] = [];
  const mentions: unknown[] = [];
  const webhook = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      const message = JSON.parse(body);
      alerts.push(message.content);
      mentions.push(message.allowed_mentions);
      response.writeHead(204).end();
    });
  });
  await new Promise<void>((ready) => webhook.listen(0, "127.0.0.1", ready));
  const address = webhook.address();
  if (address === null || typeof address === "string") throw new Error("The webhook server has no port.");

  try {
    const origin = join(work, "origin");
    const state = join(work, "state");
    const bin = join(work, "bin");
    const calls = join(work, "calls");
    const failMoves = join(work, "fail-moves");
    const failInstall = join(work, "fail-install");
    const crashMoves = join(work, "crash-moves");
    for (const folder of [origin, state, bin]) mkdirSync(folder);
    writeFileSync(
      join(bin, "bun"),
      `#!/bin/bash
echo "$(git rev-parse HEAD) $*" >>'${calls}'
if [ "$1" = install ]; then [ ! -e '${failInstall}' ]; elif [ -e '${crashMoves}' ]; then kill -KILL $$; else [ ! -e '${failMoves}' ]; fi
`,
    );
    chmodSync(join(bin, "bun"), 0o755);
    const commit = (lock: string, note: string) => {
      writeFileSync(join(origin, "bun.lock"), lock);
      writeFileSync(join(origin, "note"), note);
      git(origin, "add", "bun.lock", "note");
      git(origin, "commit", "--quiet", "-m", note);
      return git(origin, "rev-parse", "HEAD");
    };
    git(origin, "init", "--quiet", "--initial-branch=main");
    const first = commit("lock 1", "first");
    git(work, "clone", "--quiet", `file://${origin}`, join(state, "checkout"));

    const start = () => {
      rmSync(calls, { force: true });
      return new Promise<{ code: number | null; calls: string[]; output: string }>((done, fail) => {
        const child = spawn("/bin/bash", [RUNNER], {
          env: {
            PATH: [bin, process.env.PATH].join(delimiter),
            HOME: work,
            STATE_DIRECTORY: state,
            HOSTED_POOL_ALERT_WEBHOOK_URL: `http://127.0.0.1:${address.port}/hook-secret`,
          },
        });
        let output = "";
        child.stdout.on("data", (chunk) => {
          output += chunk;
        });
        child.stderr.on("data", (chunk) => {
          output += chunk;
        });
        child.on("error", fail);
        child.on("close", (code) =>
          done({ code, calls: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [], output }),
        );
      });
    };
    const install = (sha: string) => `${sha} install --frozen-lockfile --ignore-scripts`;
    const moves = (sha: string) => `${sha} scripts/hosting/leaseweb-pool.ts moves --apply`;
    const same = (actual: string[], expected: string[]) => JSON.stringify(actual) === JSON.stringify(expected);

    const one = await start();
    check("the first run installs and then does the moves", same(one.calls, [install(first), moves(first)]), one);
    const two = await start();
    check("a run with the same lockfile does only the moves", same(two.calls, [moves(first)]), two);

    const second = commit("lock 2", "second");
    writeFileSync(failInstall, "");
    const three = await start();
    check("a failed install stops the run", three.code === 1 && same(three.calls, [install(second)]), three);
    rmSync(failInstall);
    const four = await start();
    check(
      "the next run installs again and uses the newest main",
      four.code === 0 && same(four.calls, [install(second), moves(second)]),
      four,
    );
    check("one failed run sends no alert", alerts.length === 0, alerts);

    git(join(state, "checkout"), "remote", "set-url", "origin", `file://${join(work, "absent")}`);
    const five = await start();
    check("the moves go on when GitHub does not answer", five.code === 0 && same(five.calls, [moves(second)]), five);

    writeFileSync(failMoves, "");
    const failed = [await start(), await start()];
    check("two failed runs send no alert", alerts.length === 0 && failed.every(({ code }) => code === 1), alerts);
    await start();
    check(
      "the third failed run sends one alert",
      alerts.length === 1 && alerts[0]?.includes("3 runs") === true,
      alerts,
    );
    const sixth = await start();
    check("the fourth failed run sends no second alert", alerts.length === 1, alerts);
    check("the output does not have the webhook address", !sixth.output.includes("hook-secret"), sixth.output);
    rmSync(failMoves);
    await start();
    check(
      "the first good run sends a recovery message",
      alerts.length === 2 && alerts[1]?.includes("🟢") === true,
      alerts,
    );
    await start();
    check("a later good run is quiet", alerts.length === 2, alerts);
    writeFileSync(crashMoves, "");
    const crash = await start();
    check(
      "a crash of the moves sends an alert at once",
      crash.code === 1 && alerts.length === 3 && alerts[2]?.includes("Move crashed") === true,
      alerts,
    );
    const tagged = { parse: [], roles: [BACKEND_TEAM_ROLE_ID] };
    check(
      "a problem tags the backend team and a recovery does not",
      isDeepStrictEqual(mentions, [tagged, { parse: [] }, tagged]) &&
        isDeepStrictEqual(
          alerts.map((text) => text.startsWith(`<@&${BACKEND_TEAM_ROLE_ID}> `)),
          [true, false, true],
        ),
      [alerts, mentions],
    );
  } finally {
    webhook.close();
    rmSync(work, { recursive: true, force: true });
  }

  await checkKeyList();

  const names = [
    "CLOUDFLARE_ACCOUNT_ID",
    "LEASEWEB_API_KEY_NL",
    "LEASEWEB_API_KEY_DE",
    "LEASEWEB_API_KEY_US",
    "CONTABO_CLIENT_ID",
    "CONTABO_CLIENT_SECRET",
    "CONTABO_API_USER",
    "CONTABO_API_PASSWORD",
    "HOSTED_POOL_ALERT_WEBHOOK_URL",
  ];
  const source: NodeJS.ProcessEnv = {
    ...Object.fromEntries(names.map((name) => [name, `value-of-${name}`])),
    CONTABO_API_PASSWORD: 'a"b\\c$d',
    POOL_OPERATOR_CLOUDFLARE_API_TOKEN: "narrow-token",
    CLOUDFLARE_API_TOKEN: "wide-token",
    STRIPE_SECRET_KEY: "stripe-key",
    HOSTED_ARCHIVE_KEY_SECRET: "archive-key",
    B2_APPLICATION_KEY_EU: "b2-key",
    OPERATOR_KEYS_HOST: "root@core.example.test",
  };
  const environment = operatorEnvironment(source);
  check(
    "the machine gets the narrow Cloudflare token and no other secret",
    environment.includes('CLOUDFLARE_API_TOKEN="narrow-token"\n') &&
      !/wide-token|stripe-key|archive-key|b2-key/u.test(environment) &&
      environment.trim().split("\n").length === names.length + 2,
    environment.split("\n").map((line) => line.split("=")[0]),
  );
  check(
    "the operator keys come from the machine itself",
    environment.includes('OPERATOR_KEYS_HOST="root@localhost"\n'),
  );
  check("quotes and backslashes are escaped", environment.includes('CONTABO_API_PASSWORD="a\\"b\\\\c$d"\n'));
  const refuses = (change: NodeJS.ProcessEnv) => {
    try {
      operatorEnvironment({ ...source, ...change });
      return false;
    } catch {
      return true;
    }
  };
  check("a missing value stops the send", refuses({ POOL_OPERATOR_CLOUDFLARE_API_TOKEN: undefined }));
  check("a value with a line break stops the send", refuses({ CONTABO_CLIENT_ID: "a\nSTRIPE=b" }));

  const passed = checks.every((item) => item.passed);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
  for (const item of checks) process.stdout.write(`${item.passed ? "ok  " : "FAIL"} ${item.name}\n`);
  if (!passed) process.exitCode = 1;
}

await run();
