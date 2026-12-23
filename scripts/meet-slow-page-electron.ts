import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_PROVIDERS, DEFAULT_VOICE_MODEL_ID } from "@openbot/contracts/ipc";
import { sourceTextValues } from "@openbot/i18n/source";
import { Effect } from "effect";
import { app, BrowserWindow } from "electron";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { BrowserHost } from "../src/backend/browser-host";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";

type SourceKey = Parameters<typeof sourceTextValues>[1];

interface MeetPage {
  name: string;
  startPageMs: number;
  loadMs: number;
  formMs: number | null;
  confirmMs: number;
  outcome: SourceKey;
  minimumMs: number;
  maximumMs: number;
}

const root = dirname(fileURLToPath(import.meta.url));
const output = process.argv.find((arg) => arg.startsWith("--output="))?.slice("--output=".length);
assert(output);

const pages: MeetPage[] = [
  {
    name: "page that loads for 50 seconds",
    startPageMs: 0,
    loadMs: 50000,
    formMs: 1000,
    confirmMs: 1000,
    outcome: "status.agent.meetStepAdmit",
    minimumMs: 50000,
    maximumMs: 65000,
  },
  {
    name: "form after 30 seconds and confirmation after 30 seconds",
    startPageMs: 0,
    loadMs: 0,
    formMs: 30000,
    confirmMs: 30000,
    outcome: "status.agent.meetStepAdmit",
    minimumMs: 60000,
    maximumMs: 75000,
  },
  {
    name: "loaded page without a guest form",
    startPageMs: 0,
    loadMs: 0,
    formMs: null,
    confirmMs: 0,
    outcome: "status.agent.meetFormTimeout",
    minimumMs: 45000,
    maximumMs: 55000,
  },
  {
    name: "start page that loads for 60 seconds",
    startPageMs: 60000,
    loadMs: 0,
    formMs: 1000,
    confirmMs: 1000,
    outcome: "status.agent.meetStepAdmit",
    minimumMs: 0,
    maximumMs: 20000,
  },
  {
    name: "page that loads for 130 seconds",
    startPageMs: 0,
    loadMs: 130000,
    formMs: 1000,
    confirmMs: 1000,
    outcome: "status.agent.meetStepAdmit",
    minimumMs: 130000,
    maximumMs: 150000,
  },
];
const outcomes: SourceKey[] = [
  "status.agent.meetStepAdmit",
  "status.agent.meetFormTimeout",
  "status.agent.meetRequestTimeout",
  "status.agent.meetFailed",
  "status.agent.meetDeclined",
];

function pageHtml(page: MeetPage) {
  return `<!doctype html><title>Meet</title><main>Getting ready...</main><script>
    const main = document.querySelector("main");
    const formMs = ${JSON.stringify(page.formMs)};
    addEventListener("load", () => {
      if (formMs === null) return;
      setTimeout(() => {
        main.innerHTML = '<input placeholder="Enter your name"><button>Ask to join</button>';
        main.querySelector("button").onclick = () => {
          main.textContent = "Please wait";
          setTimeout(() => { main.textContent = "Asking to join"; }, ${page.confirmMs});
        };
      }, formMs);
    });
  </script><script src="/client.js" async></script>`;
}

function servePage(host: MeetPage) {
  return async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/client.js" || pathname === "/start.js") {
      await new Promise((resolve) => setTimeout(resolve, pathname === "/start.js" ? host.startPageMs : host.loadMs));
      return new Response("", { headers: { "content-type": "text/javascript" } });
    }
    if (pathname === "/abc-defg-hij") return new Response(pageHtml(host), { headers: { "content-type": "text/html" } });
    const start = pathname === "/" ? '<script src="/start.js" async></script>' : "";
    const html = `<!doctype html><title>Meet</title>${start}`;
    return new Response(html, { headers: { "content-type": "text/html" } });
  };
}

async function joinPage(page: MeetPage, index: number) {
  const folder = join(root, `join-${index}`);
  await mkdir(folder, { recursive: true });
  const window = new BrowserWindow({ show: false, width: 1280, height: 800 });
  const browser = new BrowserHost(window, join(folder, "downloads"), join(folder, "tabs.json"), { tabLimit: () => 2 });
  const database = new OpenBotDatabase(folder);
  const store = new AgentStore(folder, join(folder, "home"), database);
  const agents = new AgentService({
    store,
    mailbox: new MailboxStore(folder, store.sharedRoot, database),
    browser,
    meet: {
      browser,
      transcribe: () => Effect.succeed(""),
      hasSpeech: () => Effect.succeed(true),
      models: {
        defaultModel: () => DEFAULT_VOICE_MODEL_ID,
        available: () => Effect.succeed({ available: [DEFAULT_VOICE_MODEL_ID], serverModelName: null }),
        save: () => Effect.void,
      },
    },
    preferredProvider: "codex",
    offProviders: [...AGENT_PROVIDERS],
    promptSuggestions: () => false,
    finishCheck: false,
  });
  await runCauseEffect(agents.initialize());
  const agent = await runCauseEffect(
    store.createAgent({ name: "Chief", description: "Take notes.", avatarSeed: "chief", avatarHue: 245 }),
  );
  const { promise, resolve } = Promise.withResolvers<{ outcome: SourceKey; ms: number }>();
  const sentAt = performance.now();
  agents.on("event", (event) => {
    if (event.type !== "conversation" || event.snapshot.agentId !== agent.id) return;
    for (const { text } of event.snapshot.messages) {
      const outcome = outcomes.find((key) => sourceTextValues(text, key));
      if (outcome) resolve({ outcome, ms: Math.round(performance.now() - sentAt) });
    }
  });
  app.once("session-created", (session) => session.protocol.handle("https", servePage(page)));
  await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "/meet https://meet.google.com/abc-defg-hij" }));
  const result = await promise;
  if (result.outcome === "status.agent.meetStepAdmit")
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "/meet leave" }));
  return {
    name: page.name,
    ...result,
    expected: page.outcome,
    passed: result.outcome === page.outcome && result.ms >= page.minimumMs && result.ms <= page.maximumMs,
  };
}

app.setPath("userData", join(root, "profile"));
void app
  .whenReady()
  .then(async () => {
    const index = Number(process.argv.find((arg) => arg.startsWith("--page="))?.slice("--page=".length));
    const page = pages[index];
    assert(page);
    const result = await joinPage(page, index);
    await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
    app.exit(result.passed ? 0 : 1);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    app.exit(1);
  });
