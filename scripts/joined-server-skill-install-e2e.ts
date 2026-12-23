import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { decodeInstalledSkills, type InstalledSkill, type InstallSkillInput } from "@openbot/contracts/ipc";
import { SKILLS_ADMIN_ROUTES } from "@openbot/contracts/team-protocol/skills-admin-v1";
import { plugin } from "bun";

const HOST_WORK_MS = 16_500;
const SERVER_ID = "joined-server";
const REPORT = ".openbot-build/joined-server-skill-install-e2e.json";
const INSTALLED = {
  skillId: "github:acme/skills@0123456789abcdef0123456789abcdef01234567:skills/large",
  slug: "large",
  name: "Large",
  installedVersion: 1,
  availableVersion: 1,
  state: "installed",
};

type IpcListener = (event: { senderFrame: { url: string } }, payload: unknown) => unknown;
const listeners = new Map<string, IpcListener>();

delete process.env.ELECTRON_RENDERER_URL;

plugin({
  name: "joined-server-skill-install-electron-boundary",
  setup(build) {
    build.module("electron", () => ({
      loader: "object",
      exports: {
        ipcMain: { handle: (channel: string, listener: IpcListener) => listeners.set(channel, listener) },
        app: {},
        shell: {},
        webContents: {},
        BrowserWindow: class {},
        MessageChannelMain: class {},
      },
    }));
  },
});

const { agentAdminIpcHandlers } = await import("../src/main/ipc/agent-admin-handlers");
const { RemoteServerClient } = await import("../src/main/remote-server-client");

const host = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 60,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    await Bun.sleep(HOST_WORK_MS);
    return Response.json(path === SKILLS_ADMIN_ROUTES.install ? INSTALLED : [INSTALLED]);
  },
});

const client = new RemoteServerClient({
  appVersion: null,
  servers: {
    require: (id) => ({
      id,
      name: "Joined server",
      apiUrl: `http://127.0.0.1:${String(host.port)}`,
      fingerprint: "",
      username: "ada",
      encryptedToken: "",
      remoteDesktopAvailable: false,
      role: "admin",
    }),
    token: () => "session",
  },
  connections: {
    compatibilityFor: () => null,
    issueFor: () => null,
    setCompatibility: () => undefined,
    clearStaleIssue: () => undefined,
    reportError: () => undefined,
  },
  transport: null,
});

const stub = <Methods extends object>(methods: Methods) => Object.assign(Object.create(null), methods);
const { agentAdmin } = agentAdminIpcHandlers(
  stub({
    remoteServers: {
      supportsCapability: () => true,
      request: client.request.bind(client),
    },
  }),
);

async function invoke(channel: string, payload: InstallSkillInput | string): Promise<InstalledSkill[]> {
  const listener = listeners.get(channel);
  assert.ok(listener);
  const answer = await listener({ senderFrame: { url: "openbot-app://app/" } }, { serverId: SERVER_ID, payload });
  return decodeInstalledSkills([answer].flat());
}

agentAdmin.installAgentSkill("install");
agentAdmin.listAgentSkills("list");

const started = performance.now();
const [install, list] = await Promise.allSettled([
  invoke("install", { agentId: "agent", skillId: INSTALLED.skillId }),
  invoke("list", "agent"),
]);
await host.stop(true);

const report = {
  hostWorkMs: HOST_WORK_MS,
  elapsedMs: Math.round(performance.now() - started),
  cases: [
    {
      name: "a skill install that takes longer than a usual request returns the installed skill",
      passed: install.status === "fulfilled" && Bun.deepEquals(install.value, [INSTALLED]),
      ...(install.status === "rejected" ? { reason: String(install.reason) } : {}),
    },
    {
      name: "a usual request to the same slow server still ends early",
      passed: list.status === "rejected",
    },
  ],
};
await mkdir(".openbot-build", { recursive: true });
await writeFile(REPORT, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exit(report.cases.every(({ passed }) => passed) ? 0 : 1);
