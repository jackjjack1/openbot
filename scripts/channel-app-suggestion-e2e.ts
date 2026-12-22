import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ChannelMessage, ChannelSummary } from "@openbot/contracts/ipc";
import { marketplaceSuggestionItemType } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { TEAM_APP_VERSION_HEADER, TEAM_PROTOCOL_VERSION_HEADER } from "@openbot/contracts/team-protocol";
import { CHANNEL_APP_SUGGESTIONS_CAPABILITY } from "@openbot/contracts/team-protocol/channel-app-suggestions-v1";
import { CHANNEL_ROUTES } from "@openbot/contracts/team-protocol/channels-v1";
import { teamCapabilitiesForProtocol, teamCapabilityHeaders } from "@openbot/contracts/team-protocol/current";
import { TEAM_PROTOCOL_V10 } from "@openbot/contracts/team-protocol/v10";
import { plugin } from "bun";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { SidebarLayoutStore } from "../src/backend/sidebar-layout-store";
import type { TeamApiBrowser } from "../src/main/team-api/dependencies";

const OUT = resolve(import.meta.dirname, "../.openbot-build/channel-app-suggestion-e2e");
const HOST_VERSION = "0.0.0-e2e";
const OWNER = { username: "owner-user", password: "owner-password-123" };
const STEP_DEADLINE_MS = 60_000;
const ANSWER = "Connect WhatsApp in Marketplace > Apps > WhatsApp.";

plugin({
  name: "channel-app-suggestion-electron-boundary",
  setup(build) {
    class Inert {}
    build.module("electron", () => ({
      loader: "object",
      exports: {
        app: { getPath: () => tmpdir(), getVersion: () => HOST_VERSION, isPackaged: false, on: () => undefined },
        BrowserWindow: Object.assign(class extends Inert {}, { getAllWindows: () => [] }),
        MessageChannelMain: class extends Inert {},
        Notification: Object.assign(class extends Inert {}, { isSupported: () => false }),
        clipboard: {},
        dialog: {},
        ipcMain: { handle: () => undefined, removeHandler: () => undefined, on: () => undefined },
        nativeImage: {},
        net: {},
        powerMonitor: { on: () => undefined },
        safeStorage: { isEncryptionAvailable: () => false },
        screen: {},
        session: {},
        shell: { openExternal: async () => undefined },
        systemPreferences: {},
        webContents: { getAllWebContents: () => [] },
      },
    }));
  },
});

const { TeamApiServer } = await import("../src/main/team-api-server");
const { TeamStore } = await import("../src/main/team-store");

interface Step {
  name: string;
  passed: boolean;
  detail?: unknown;
  error?: string;
}

const report: { passed: boolean; unverified: string[]; steps: Step[] } = {
  passed: false,
  unverified: [
    "The copy of the card from the agent's channel thread into the channel. It needs a real agent turn; run it in the dev app.",
    "The live sync log of the channel. It uses the same shownChannelMessage check as the page read.",
    "The channel views of the desktop app, the web client and the phone.",
  ],
  steps: [],
};

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  process.stdout.write(`- ${name}\n`);
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error(`No result within ${STEP_DEADLINE_MS} ms.`)), STEP_DEADLINE_MS);
      }),
    ]);
    report.steps.push({ name, passed: true, detail: value });
    return value;
  } catch (error) {
    report.steps.push({ name, passed: false, error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    clearTimeout(deadline);
  }
}

const unused = () => Effect.die(new Error("Not used by this check."));
const agentBrowser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};
const teamBrowser: TeamApiBrowser = {
  listTabs: () => [],
  getControlState: () => ({ sessions: [] }),
  open: unused,
  activate: unused,
  navigate: unused,
  reload: unused,
  stop: unused,
  answerPermission: unused,
  takeUserControl: unused,
  startTeach: unused,
  stopTeach: () => [],
  releaseUserControl: () => {},
  releaseUserControlHeldBy: () => {},
  releaseUserControlRefused: () => {},
  close: unused,
  capturePreview: unused,
  setVisible: unused,
  getDisplayState: () => ({ tabs: [], activeTabId: null }),
  loadUrl: unused,
  isPrivate: () => false,
  startView: unused,
  dispatchViewInput: unused,
  copyViewSelection: unused,
  answerViewDialog: unused,
  importSignIn: unused,
  answerHttpSignIn: unused,
  changeElementNotes: unused,
  takeElementNotes: unused,
};

const root = await mkdtemp(join(tmpdir(), "openbot-channel-app-suggestion-"));
const userData = join(root, "user-data");
const home = join(root, "home");

interface Host {
  database: OpenBotDatabase;
  agents: AgentService;
  server: InstanceType<typeof TeamApiServer>;
  port: number;
}

let host: Host | null = null;

async function startHost(): Promise<Host> {
  const database = new OpenBotDatabase(userData);
  const agentStore = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, agentStore.sharedRoot, agentStore.database);
  const sidebar = new SidebarLayoutStore(join(userData, "sidebar-layout.json"));
  const team = new TeamStore(join(userData, "openbot-team-server-v2.json"));
  await runCauseEffect(sidebar.initialize());
  await runCauseEffect(agentStore.initialize());
  await runCauseEffect(mailbox.initialize());
  await runCauseEffect(team.initialize());
  if (!team.getIdentity()) await runCauseEffect(team.configure("E2E Host", OWNER.username, OWNER.password));
  const agents = new AgentService({ store: agentStore, mailbox, browser: agentBrowser, sidebarLayout: sidebar });
  const server = new TeamApiServer({
    store: team,
    agents,
    mailbox,
    channels: agents.channels,
    browser: teamBrowser,
    sidebarLayout: sidebar,
    appVersion: HOST_VERSION,
  });
  const port = await Effect.runPromise(server.start());
  return { database, agents, server, port };
}

async function stopHost(): Promise<void> {
  if (!host) return;
  const stopping = host;
  host = null;
  await Effect.runPromise(stopping.server.stop()).catch(() => undefined);
  await runCauseEffect(stopping.agents.stop()).catch(() => undefined);
  stopping.database.close();
}

function current(): Host {
  assert.ok(host, "The host is not running.");
  return host;
}

const CURRENT = teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10);
const OLDER = CURRENT.filter((capability) => capability !== CHANNEL_APP_SUGGESTIONS_CAPABILITY);

async function call(
  method: string,
  path: string,
  input: { token?: string; body?: unknown; capabilities?: readonly string[] } = {},
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V10),
    [TEAM_APP_VERSION_HEADER]: HOST_VERSION,
    ...teamCapabilityHeaders(TEAM_PROTOCOL_V10, input.capabilities ?? CURRENT),
  };
  if (input.body !== undefined) headers["Content-Type"] = "application/json";
  if (input.token) headers.Authorization = `Bearer ${input.token}`;
  const response = await fetch(`http://127.0.0.1:${current().port}${path}`, {
    method,
    headers,
    body: input.body === undefined ? null : JSON.stringify(input.body),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
}

async function login(): Promise<string> {
  const response = await call("POST", TEAM_API_ROUTES.auth.login, { body: OWNER });
  assert.equal(response.status, 200, `Sign-in returned ${response.status}.`);
  const body = response.body;
  assert.ok(isDynamicRecord(body) && typeof body.sessionToken === "string", "Sign-in returned no session.");
  return body.sessionToken;
}

function itemTypes(body: unknown): (string | null)[] {
  assert.ok(isDynamicRecord(body) && Array.isArray(body.messages), "The channel page has no messages.");
  return body.messages.map((entry) =>
    isDynamicRecord(entry) && isDynamicRecord(entry.message) && typeof entry.message.itemType === "string"
      ? entry.message.itemType
      : null,
  );
}

function summaryOf(body: unknown, channelId: string): ChannelSummary {
  const list = isDynamicRecord(body) && Array.isArray(body.channels) ? body.channels : body;
  assert.ok(Array.isArray(list), "The channel list is not a list.");
  const summary = list.find((entry): entry is ChannelSummary => isDynamicRecord(entry) && entry.id === channelId);
  assert.ok(summary, "The channel is not in the list.");
  return summary;
}

const CARD_TYPE = marketplaceSuggestionItemType({ appId: "whatsapp" });

try {
  host = await startHost();
  const token = await step("the owner signs in through the Team API", login);

  const channelId = await step("a channel with one agent has an answer and then an app card", async () => {
    const { agents } = current();
    const agent = await runCauseEffect(
      agents.createAgentProfile({ name: "Bridge", description: "Bridge", avatarSeed: "bridge", avatarHue: null }),
    );
    const id = randomUUID();
    const channel = await runCauseEffect(
      agents.channels.command(
        {
          type: "save",
          operationId: randomUUID(),
          channelId: id,
          draft: {
            name: "bridge",
            title: "",
            instructions: "",
            members: [{ agentId: agent.id }],
            leadAgentId: agent.id,
          },
        },
        { id: "local", name: "Alex" },
      ),
    );
    const at = new Date().toISOString();
    const entry = (messageId: string, message: ChannelMessage["message"]): ChannelMessage => ({
      id: messageId,
      channelId: id,
      sequence: 0,
      author: { kind: "agent", id: agent.id, name: agent.name },
      taskId: null,
      superseded: false,
      message,
    });
    const answered = agents.channels.store.captureMessage(
      channel,
      entry("answer", { id: "answer", author: "assistant", status: "completed", createdAt: at, text: ANSWER }),
    );
    agents.channels.store.captureMessage(
      answered,
      entry("card", {
        id: "card",
        author: "system",
        source: "system",
        status: "completed",
        createdAt: at,
        itemType: CARD_TYPE,
        text: "Suggested a Marketplace app: whatsapp.",
      }),
    );
    return id;
  });

  await step(`a client with ${CHANNEL_APP_SUGGESTIONS_CAPABILITY} reads the app card in the channel`, async () => {
    const page = await call("POST", CHANNEL_ROUTES.read, { token, body: { channelId } });
    assert.equal(page.status, 200, `The channel read returned ${page.status}.`);
    const types = itemTypes(page.body);
    assert.ok(types.includes(CARD_TYPE), `The card is missing: ${JSON.stringify(types)}.`);
    return { itemTypes: types };
  });

  await step(
    `an older client without ${CHANNEL_APP_SUGGESTIONS_CAPABILITY} reads the answer but not the card`,
    async () => {
      const page = await call("POST", CHANNEL_ROUTES.read, { token, body: { channelId }, capabilities: OLDER });
      assert.equal(page.status, 200, `The channel read returned ${page.status}.`);
      const types = itemTypes(page.body);
      assert.ok(!types.includes(CARD_TYPE), `An older client got the card: ${JSON.stringify(types)}.`);
      assert.ok(
        isDynamicRecord(page.body) &&
          Array.isArray(page.body.messages) &&
          page.body.messages.some(
            (item) => isDynamicRecord(item) && isDynamicRecord(item.message) && item.message.text === ANSWER,
          ),
        "The older client did not get the answer with the Marketplace path.",
      );
      return { itemTypes: types };
    },
  );

  await step("the channel list shows the answer as the preview and counts only the answer as unread", async () => {
    const list = await call("GET", CHANNEL_ROUTES.list, { token });
    assert.equal(list.status, 200, `The channel list returned ${list.status}.`);
    const summary = summaryOf(list.body, channelId);
    assert.equal(summary.lastMessage?.text, ANSWER, `The preview is ${JSON.stringify(summary.lastMessage)}.`);
    assert.equal(summary.unreadCount, 1, `The unread count is ${summary.unreadCount}.`);
    return { preview: summary.lastMessage?.text, unreadCount: summary.unreadCount };
  });

  report.passed = true;
} finally {
  await stopHost();
  await rm(root, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ passed: report.passed, steps: report.steps.length }, null, 2)}\n`);
}
process.exit(report.passed ? 0 : 1);
