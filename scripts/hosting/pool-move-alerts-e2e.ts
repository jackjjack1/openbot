import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { BACKEND_TEAM_ROLE_ID } from "../../apps/auth-api/src/server/hosted-pool-alert";

const root = resolve(import.meta.dirname, "../..");
const out = join(root, ".openbot-build", "pool-move-alerts-e2e");
const migrations = join(root, "apps/auth-api/migrations");
const WEBHOOK = "https://discord.example.test/hook-secret";
const SERVER = "11111111-2222-4333-8444-555555555555";
const OLD = "contabo:101";
const NEW = "leaseweb:103";
const OLD_ADDRESS = "192.0.2.1";
const NEW_ADDRESS = "192.0.2.3";
const CURRENT_KEY = "current";
const EARLIER_KEY = "earlier";
const OTHER_SERVER = "99999999-2222-4333-8444-555555555555";
const keyName = (host: string, server: string) => `openbot-${host.replace(":", "-")}-${server}`;

const wrangler = `import { DatabaseSync } from "node:sqlite";
const sql = process.argv.find(arg => arg.startsWith("--command=")).slice("--command=".length);
const db = new DatabaseSync(process.env.DB_FILE);
try {
  process.stdout.write(JSON.stringify([{ results: db.prepare(sql).all() }]));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: { text: error.message } }));
  process.exitCode = 1;
}
`;

const provider = `import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const home = process.env.HOME;
const fails = (name) => existsSync(join(home, name));
const page = (data) => Response.json({ data, _pagination: { totalPages: 1 } });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input);
  const method = init.method ?? "GET";
  if (url.href === "${WEBHOOK}") {
    if (fails("discord-fails")) return new Response(null, { status: 500 });
    appendFileSync(join(home, "alerts"), JSON.stringify(JSON.parse(init.body)) + "\\n");
    return new Response(null, { status: 204 });
  }
  if (url.host === "auth.contabo.com") return Response.json({ access_token: "token", expires_in: 300 });
  if (url.host === "api.contabo.com") {
    if (url.pathname === "/v1/secrets") {
      return method === "GET" ? page([]) : Response.json({ data: [{ secretId: 1, name: "key" }] });
    }
    if (url.pathname === "/v1/compute/images") return page([{ imageId: "image", name: "ubuntu-26.04" }]);
    if (url.pathname === "/v1/compute/instances/101" && method === "PUT") {
      if (fails("erase-fails")) return new Response(null, { status: 500 });
      writeFileSync(join(home, "reinstalled"), "");
      return Response.json({ data: [{}] });
    }
    if (url.pathname === "/v1/compute/instances/101") {
      if (fails("contabo-fails")) return new Response(null, { status: 403 });
      return Response.json({ data: [{ instanceId: 101, displayName: "pool-0123456789ab", region: "EU",
        productId: "V153", status: "running", ipConfig: { v4: { ip: "192.0.2.1" } } }] });
    }
  }
  if (url.pathname === "/publicCloud/v1/vps/103") {
    return Response.json({ id: "103", datacenter: "AMS-01", pack: "Leaseweb VPS 2", reference: "pool",
      state: "RUNNING", ips: [{ ip: "192.0.2.3", version: 4, mainIp: true }] });
  }
  throw new Error("Unexpected request " + method + " " + url.host + url.pathname);
};
`;

const ssh = `import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const knownFile = join(process.env.HOME, "known-hosts.json");
const known = JSON.parse(readFileSync(knownFile, "utf8"));
const alias = process.argv.find((arg) => arg.startsWith("HostKeyAlias="))?.slice("HostKeyAlias=".length);
const name = alias ?? process.argv.at(-2).slice("root@".length);
if ((known[name] ?? "${CURRENT_KEY}") !== "${CURRENT_KEY}") {
  process.stderr.write("Host key verification failed.\\n");
  process.exit(255);
}
writeFileSync(knownFile, JSON.stringify({ ...known, [name]: "${CURRENT_KEY}" }));
const command = process.argv.at(-1);
const source = process.argv.at(-2) === "root@${OLD_ADDRESS}";
const fails = (name) => existsSync(join(process.env.HOME, name));
const update = (sql) => new DatabaseSync(process.env.DB_FILE).exec(sql);
const answer = (text) => process.stdout.write(text + "\\n");
if (command.includes("X-AppImage-Version")) {
  answer(["version=" + (source && fails("state-fails") ? "" : "0.90.0"), "user=user", "ids=1000:1000",
    "enabled=disabled", "data=" + (source ? "yes" : "no"), "hostkey=ssh-ed25519 AAAAhost"].join("\\n"));
} else if (command.includes("export -")) {
  if (fails("customer-stops")) update("UPDATE hosted_servers SET desired_state = 'stopped'");
  if (fails("export-fails")) process.exit(1);
} else if (command.includes("started=0")) {
  if (fails("restart-fails")) process.exit(1);
} else if (command.includes("du -sb")) answer("1000000");
else if (command.includes("df -B1")) answer("1000000000000");
else if (command.includes("ssh-keygen -q")) answer("ssh-ed25519 AAAAdirect openbot-move");
else if (command.includes("is-active")) answer("active");
else if (command.startsWith("cat /var/lib/openbot-move-report")) answer("members=10 10\\nfinished=1");
else if (command.includes("openbot-move-failed ]")) answer("no");
else if (command.includes("move-from-boat.sh offer")) update("UPDATE operator_hosts SET seen_at = unixepoch() * 1000 WHERE host_id = '${NEW}'");
else if (command === "bash -s") answer("checked=yes\\ncontainers=" + (source && fails("has-containers") ? 2 : 0));
`;

const sshKeygen = `import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [option, name] = process.argv.slice(2);
if (option === "-R") {
  const file = join(process.env.HOME, "known-hosts.json");
  const known = JSON.parse(readFileSync(file, "utf8"));
  delete known[name];
  writeFileSync(file, JSON.stringify(known));
}
`;

const knownHostsSchema = z.record(z.string(), z.string());

interface Scenario {
  name: string;
  faults?: string[];
  setup?: string;
  runs?: number;
  apply?: boolean;
  clearAfterFirst?: string;
  known?: Record<string, string>;
  knownAfter?: Record<string, string>;
  exit: number;
  host: string;
  alerts: string[][];
}

const scenarios: Scenario[] = [
  {
    name: "a good move",
    exit: 0,
    host: NEW,
    knownAfter: { [keyName(NEW, SERVER)]: CURRENT_KEY },
    alerts: [["🚚 **Moved**", NEW, "offline", `${OLD} free`]],
  },
  {
    name: "a new machine that was reinstalled after an earlier contact",
    known: { [NEW_ADDRESS]: EARLIER_KEY, [keyName(NEW, SERVER)]: EARLIER_KEY },
    exit: 0,
    host: NEW,
    knownAfter: { [keyName(NEW, SERVER)]: CURRENT_KEY },
    alerts: [["🚚 **Moved**", NEW, `${OLD} free`]],
  },
  {
    name: "an old machine that was reinstalled before it got this server",
    known: { [OLD_ADDRESS]: EARLIER_KEY, [keyName(OLD, OTHER_SERVER)]: EARLIER_KEY },
    exit: 0,
    host: NEW,
    knownAfter: { [keyName(OLD, OTHER_SERVER)]: EARLIER_KEY, [keyName(NEW, SERVER)]: CURRENT_KEY },
    alerts: [["🚚 **Moved**", NEW, `${OLD} free`]],
  },
  {
    name: "an old machine with a new host key while it has this server",
    known: { [keyName(OLD, SERVER)]: EARLIER_KEY },
    exit: 1,
    host: OLD,
    knownAfter: { [keyName(OLD, SERVER)]: EARLIER_KEY },
    alerts: [["⚠️ **Move failed**", `the server stays on ${OLD}`]],
  },
  {
    name: "a copy that fails",
    faults: ["export-fails"],
    exit: 1,
    host: OLD,
    alerts: [["⚠️ **Move failed**", `${OLD} runs it again`]],
  },
  {
    name: "a copy that fails and OpenBot that does not start again",
    faults: ["export-fails", "restart-fails"],
    exit: 1,
    host: OLD,
    alerts: [["⚠️ **Move failed**", `OpenBot did not start again on ${OLD}`]],
  },
  {
    name: "an error before the server stops, in two runs",
    faults: ["state-fails"],
    runs: 2,
    exit: 1,
    host: OLD,
    alerts: [["⚠️ **Move failed**", `the server stays on ${OLD}`, "did not give the OpenBot version"]],
  },
  {
    name: "two different errors before the server stops",
    faults: ["contabo-fails", "state-fails"],
    clearAfterFirst: "contabo-fails",
    runs: 2,
    exit: 1,
    host: OLD,
    alerts: [
      ["⚠️ **Move failed**", `the server stays on ${OLD}`, "403"],
      ["⚠️ **Move failed**", `the server stays on ${OLD}`, "did not give the OpenBot version"],
    ],
  },
  {
    name: "an alert that Discord refuses the first time",
    faults: ["state-fails", "discord-fails"],
    clearAfterFirst: "discord-fails",
    runs: 2,
    exit: 1,
    host: OLD,
    alerts: [["⚠️ **Move failed**", `the server stays on ${OLD}`]],
  },
  {
    name: "a good move with an old machine that is not erased",
    faults: ["erase-fails"],
    exit: 1,
    host: NEW,
    alerts: [["⚠️ **Move check**", `the server is on ${NEW}`, `examine ${OLD}`]],
  },
  {
    name: "a customer who stops the server during the move",
    faults: ["customer-stops"],
    exit: 0,
    host: OLD,
    alerts: [["⚠️ **Move failed**", "changed during its move", OLD]],
  },
  {
    name: "no ready machine, in two runs",
    setup: "UPDATE operator_hosts SET assign_token_hash = NULL",
    runs: 2,
    exit: 0,
    host: OLD,
    alerts: [["⏳ **Move waits**", "no ready VPS02"]],
  },
  {
    name: "data that the move does not copy",
    faults: ["has-containers"],
    exit: 0,
    host: OLD,
    alerts: [["⏳ **Move waits**", "does not copy"]],
  },
  {
    name: "a wait that the customer did not request",
    faults: ["has-containers"],
    setup: "UPDATE hosted_servers SET move_requested_at = NULL, last_active_at = 1",
    exit: 0,
    host: OLD,
    alerts: [],
  },
  {
    name: "a run without --apply",
    setup: "UPDATE operator_hosts SET assign_token_hash = NULL",
    apply: false,
    exit: 0,
    host: OLD,
    alerts: [],
  },
];

function execute(dir: string, file: string, apply: boolean) {
  return new Promise<{ exit: number | null; output: string }>((done, fail) => {
    const child = spawn(
      process.execPath,
      [
        "--no-env-file",
        "--preload",
        join(dir, "provider.js"),
        join(import.meta.dirname, "leaseweb-pool.ts"),
        "moves",
        `--keys=${join(dir, "operator-keys")}`,
        ...(apply ? ["--apply"] : []),
      ],
      {
        env: {
          HOME: dir,
          STATE_DIRECTORY: join(dir, "state"),
          PATH: `${dir}:/usr/bin:/bin`,
          BUN: process.execPath,
          DB_FILE: file,
          LEASEWEB_API_KEY_NL: "test",
          CONTABO_CLIENT_ID: "test",
          CONTABO_CLIENT_SECRET: "test",
          CONTABO_API_USER: "test",
          CONTABO_API_PASSWORD: "test",
          OPERATOR_KEYS_HOST: "root@core.example.test",
          HOSTED_POOL_ALERT_WEBHOOK_URL: WEBHOOK,
        },
      },
    );
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", fail);
    child.on("close", (exit) => done({ exit, output }));
  });
}

async function run(scenario: Scenario) {
  const dir = mkdtempSync(join(out, "case-"));
  const file = join(dir, "pool.db");
  const db = new DatabaseSync(file);
  try {
    for (const name of readdirSync(migrations).sort()) db.exec(readFileSync(join(migrations, name), "utf8"));
    db.exec(`
      INSERT INTO users(id, identity_key, email, created_at, updated_at) VALUES ('owner', 'owner', 'owner@example.test', 1, 1);
      INSERT INTO operator_hosts(host_id, location, product, added_at, assign_token_hash, seen_at) VALUES
        ('${OLD}', 'CEU-01', 'VPS01', 1, NULL, NULL),
        ('${NEW}', 'AMS-01', 'VPS02', 1, 'ready', unixepoch() * 1000);
      INSERT INTO hosted_servers(server_id, owner_user_id, name, operator_host, size, plan, billing_interval, currency,
        desired_state, observed_state, idempotency_key, move_requested_at, created_at, updated_at)
      VALUES ('${SERVER}', 'owner', 'Moving', '${OLD}', 'default', 'standard', 'month', 'eur',
        'running', 'running', 'moving', 1, 1, 1);
      ${scenario.setup ?? ""};
    `);
    const key = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA operator";
    const script = (name: string, body: string) =>
      writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o700 });
    writeFileSync(join(dir, "provider.js"), provider);
    writeFileSync(join(dir, "wrangler.js"), wrangler);
    writeFileSync(join(dir, "ssh.js"), ssh);
    writeFileSync(join(dir, "operator-keys"), `${key}\n`);
    script("bunx", 'exec "$BUN" --no-env-file "$HOME/wrangler.js" "$@"');
    script(
      "ssh",
      `case "$*" in *core.example.test*) echo '${key}'; exit 0;; esac\nexec "$BUN" --no-env-file "$HOME/ssh.js" "$@"`,
    );
    script("ssh-add", `echo '${key}'`);
    writeFileSync(join(dir, "ssh-keygen.js"), sshKeygen);
    writeFileSync(join(dir, "known-hosts.json"), JSON.stringify(scenario.known ?? {}));
    script("ssh-keygen", 'exec "$BUN" --no-env-file "$HOME/ssh-keygen.js" "$@"');
    script("ssh-keyscan", 'if [ -e "$HOME/reinstalled" ]; then echo "host new key"; else echo "host old key"; fi');
    for (const fault of scenario.faults ?? []) writeFileSync(join(dir, fault), "");

    let result = await execute(dir, file, scenario.apply ?? true);
    let output = result.output;
    if (scenario.clearAfterFirst) rmSync(join(dir, scenario.clearAfterFirst));
    for (let index = 1; index < (scenario.runs ?? 1); index += 1) {
      result = await execute(dir, file, scenario.apply ?? true);
      output += result.output;
    }
    const alertsFile = join(dir, "alerts");
    const messages: { content: string; allowed_mentions: unknown }[] = existsSync(alertsFile)
      ? readFileSync(alertsFile, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
    const alerts = messages.map(({ content }) => content);
    const row = db.prepare("SELECT operator_host FROM hosted_servers").get();
    const known = knownHostsSchema.parse(JSON.parse(readFileSync(join(dir, "known-hosts.json"), "utf8")));
    const passed =
      result.exit === scenario.exit &&
      (scenario.knownAfter === undefined || isDeepStrictEqual(known, scenario.knownAfter)) &&
      row?.operator_host === scenario.host &&
      alerts.length === scenario.alerts.length &&
      scenario.alerts.every((parts, index) =>
        [SERVER.slice(0, 8), "standard server", "VPS01 → VPS02", ...parts].every((part) =>
          alerts[index]?.includes(part),
        ),
      ) &&
      messages.every(({ content, allowed_mentions }) =>
        content.startsWith("🚚")
          ? isDeepStrictEqual(allowed_mentions, { parse: [] })
          : content.startsWith(`<@&${BACKEND_TEAM_ROLE_ID}> `) &&
            isDeepStrictEqual(allowed_mentions, { parse: [], roles: [BACKEND_TEAM_ROLE_ID] }),
      ) &&
      alerts.every((alert) => !alert.includes("Command failed")) &&
      !output.includes("hook-secret");
    return {
      name: scenario.name,
      passed,
      exit: result.exit,
      host: row?.operator_host,
      known,
      alerts,
      ...(passed ? {} : { output }),
    };
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

mkdirSync(out, { recursive: true });
const results: Awaited<ReturnType<typeof run>>[] = [];
const waiting = [...scenarios];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) results.push(await run(next));
  }),
);
const passed = results.every((result) => result.passed);
writeFileSync(join(out, "report.json"), `${JSON.stringify({ passed, results }, null, 2)}\n`);
for (const result of results) {
  process.stdout.write(`${result.passed ? "ok  " : "FAIL"} ${result.name}\n`);
  for (const alert of result.alerts) process.stdout.write(`       ${alert}\n`);
}
if (!passed) process.exitCode = 1;
