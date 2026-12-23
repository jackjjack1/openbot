import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { GitHubConnectorService } from "../src/main/github-connector-service";
import { GitHubConnectorStore } from "../src/main/github-connector-store";

const OUT = resolve(import.meta.dirname, "../.openbot-build/github-sign-in-renewal-e2e");
const HOUR_MS = 3_600_000;
const cipher = {
  encrypt: (value: string) => Buffer.from(value, "utf8"),
  decrypt: (value: Buffer) => value.toString("utf8"),
};

type RenewalFault = "none" | "answer lost" | "offline" | "revoked" | "unknown error";

interface Check {
  name: string;
  passed: boolean;
}

const checks: Check[] = [];
function check(name: string, condition: boolean): void {
  checks.push({ name, passed: condition });
}

function networkError(code: string): TypeError {
  return new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
}

function fakeGitHub(fault: RenewalFault) {
  let serial = 1;
  const renewalStarted = Promise.withResolvers<void>();
  const renewalAnswer = Promise.withResolvers<void>();
  const github = { renewals: 0, holdRenewal: false, renewalStarted, renewalAnswer };
  const fetch = async (address: string, init: RequestInit): Promise<Response> => {
    const { pathname } = new URL(address);
    if (pathname === "/login/device/code") return Response.json({ error: "incorrect_client_credentials" });
    if (pathname !== "/login/oauth/access_token") return Response.json({ installations: [], repositories: [] });
    github.renewals += 1;
    if (fault === "offline") throw networkError("ENOTFOUND");
    if (fault === "revoked") return Response.json({ error: "bad_refresh_token" });
    if (fault === "unknown error") return Response.json({ error: "server_error" });
    if (new URLSearchParams(String(init.body)).get("refresh_token") !== `ghr_e2e_${serial}`)
      return Response.json({ error: "incorrect_client_credentials" });
    serial += 1;
    const answer = {
      access_token: `ghu_e2e_${serial}`,
      expires_in: 28_800,
      refresh_token: `ghr_e2e_${serial}`,
      refresh_token_expires_in: 15_897_600,
    };
    if (fault === "answer lost" && serial === 2) throw networkError("ECONNRESET");
    if (github.holdRenewal) {
      github.holdRenewal = false;
      renewalStarted.resolve();
      const stopped = new Promise<never>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
      await Promise.race([renewalAnswer.promise, stopped]);
    }
    return Response.json(answer);
  };
  return { github, fetch };
}

async function withConnection(
  fault: RenewalFault,
  expiresInMs: number,
  run: (rig: {
    github: ReturnType<typeof fakeGitHub>["github"];
    start: () => Promise<GitHubConnectorService>;
    passHours: (hours: number) => void;
    hasToolFiles: () => Promise<boolean>;
  }) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "openbot-github-renewal-"));
  const services: GitHubConnectorService[] = [];
  let now = Date.now();
  const { github, fetch } = fakeGitHub(fault);
  const path = join(root, "github.json");
  await Effect.runPromise(
    new GitHubConnectorStore(path, cipher).write([
      {
        accessToken: "ghu_e2e_1",
        accessTokenExpiresAt: now + expiresInMs,
        refreshToken: "ghr_e2e_1",
        refreshTokenExpiresAt: now + 4_000 * HOUR_MS,
        login: "octocat",
        userId: 1,
        avatarUrl: null,
        mcpProxy: null,
      },
    ]),
  );
  try {
    await run({
      github,
      start: async () => {
        const service = new GitHubConnectorService({
          app: { clientId: "Iv23e2e", slug: "openbot-e2e" },
          store: new GitHubConnectorStore(path, cipher),
          toolDirectory: join(root, "tools"),
          apiUrl: "http://openbot.invalid",
          openExternal: async () => undefined,
          fetch,
          now: () => now,
        });
        services.push(service);
        await Effect.runPromise(service.load());
        return service;
      },
      passHours: (hours) => {
        now += hours * HOUR_MS;
      },
      hasToolFiles: () =>
        access(join(root, "tools")).then(
          () => true,
          () => false,
        ),
    });
  } finally {
    github.renewalAnswer.resolve();
    for (const service of services) await Effect.runPromise(service.dispose());
    await rm(root, { recursive: true, force: true });
  }
}

const token = (service: GitHubConnectorService) => Effect.runPromise(service.accessToken());

let error: string | undefined;
try {
  await withConnection("none", 8 * HOUR_MS, async ({ start, passHours }) => {
    const service = await start();
    passHours(9);
    check("a renewal gives a new token", (await token(service)) === "ghu_e2e_2");
    check("a renewed connection stays connected", service.status().state === "connected");
  });

  await withConnection("answer lost", 8 * HOUR_MS, async ({ github, start, passHours, hasToolFiles }) => {
    const service = await start();
    passHours(9);
    await token(service);
    check("a lost answer keeps the connection", service.status().state === "connected");
    await token(service);
    check("a used refresh token ends the connection", service.status().state === "expired");
    check("an ended connection asks the user to connect again", /expired/u.test(service.status().error ?? ""));
    check("an ended connection has no tool files", !(await hasToolFiles()));
    const renewals = github.renewals;
    await token(service);
    check("an ended connection starts no more renewals", github.renewals === renewals);
    check("an ended connection stays ended after a restart", (await start()).status().state === "expired");
  });

  await withConnection("revoked", 8 * HOUR_MS, async ({ start, passHours }) => {
    const service = await start();
    passHours(9);
    await token(service);
    check("a revoked sign-in ends the connection", service.status().state === "expired");
  });

  for (const fault of ["offline", "unknown error"] as const) {
    await withConnection(fault, 8 * HOUR_MS, async ({ github, start, passHours }) => {
      const service = await start();
      passHours(9);
      await token(service);
      await token(service);
      check(`${fault}: the connection stays`, service.status().state === "connected");
      check(`${fault}: OpenBot tries again`, github.renewals === 2);
    });
  }

  await withConnection("none", 8 * HOUR_MS, async ({ github, start, passHours, hasToolFiles }) => {
    const service = await start();
    passHours(9);
    github.holdRenewal = true;
    const renewal = token(service).catch(() => null);
    await github.renewalStarted.promise;
    const quit = Effect.runPromise(service.dispose());
    github.renewalAnswer.resolve();
    await Promise.all([quit, renewal]);
    check("a quit during a renewal leaves no tool files", !(await hasToolFiles()));
    const restarted = await start();
    check("a quit during a renewal keeps the new token", (await token(restarted)) === "ghu_e2e_2");
    passHours(9);
    check("the next renewal after that quit works", (await token(restarted)) === "ghu_e2e_3");
  });

  await withConnection("none", 60_000, async ({ github, start }) => {
    github.holdRenewal = true;
    const service = await start();
    await github.renewalStarted.promise;
    const quit = Effect.runPromise(service.dispose());
    github.renewalAnswer.resolve();
    await quit;
    check("a quit during the renewal at start keeps the new token", (await token(await start())) === "ghu_e2e_2");
  });

  await withConnection("none", 60_000, async ({ github, start }) => {
    github.holdRenewal = true;
    const service = await start();
    await github.renewalStarted.promise;
    await Effect.runPromise(service.disconnect(false));
    const quit = Effect.runPromise(service.dispose());
    github.renewalAnswer.resolve();
    await quit;
    check("a renewal does not restore a removed connection", (await start()).status().state === "disconnected");
  });

  await withConnection("none", 8 * HOUR_MS, async ({ start }) => {
    const service = await start();
    const status = await Effect.runPromise(service.connect(false));
    check("a refused app at sign-in still names the Client ID", /Client ID/u.test(status.error ?? ""));
    check("a refused app at sign-in keeps the saved connection", status.state === "connected");
  });
} catch (cause) {
  error = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
}

const passed = !error && checks.every((item) => item.passed);
const report = `${JSON.stringify({ passed, checks, error }, null, 2)}\n`;
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "report.json"), report);
process.stdout.write(report);
assert(passed, "github-sign-in-renewal-e2e failed");
