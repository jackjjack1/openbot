import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isKnownAgentProvider } from "@openbot/contracts/agent-providers";
import type { ClientAgentSummary, OpenBotDesktopApi } from "@openbot/contracts/ipc";
import { resolveLocale, translateFor } from "@openbot/i18n";
import { createOpenBotLogger } from "@openbot/logging";
import { assertMutationAllowed, connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords } from "./dev-automation/instance-registry";

declare global {
  interface Window {
    openbot: OpenBotDesktopApi;
  }
}

const OUT = resolve(import.meta.dirname, "../.openbot-build/settings-agent-models");
const STEP_DEADLINE_MS = 15_000;

const portArgument = process.argv.find((argument) => argument.startsWith("--port="));
const port = Number(portArgument?.slice("--port=".length));
assert.ok(Number.isInteger(port), "Name the app with --port=<OPENBOT_DEV_REMOTE_DEBUGGING_PORT>.");
const instance = readDevInstanceRecords().find((record) => record.remoteDebuggingPort === port);
assert.ok(instance, `No dev app of the registry uses the debugging port ${port}.`);
assertMutationAllowed({
  command: "settings-agent-models-e2e",
  allowMutations: process.argv.includes("--allow-mutations"),
  instanceNamed: true,
  target: instance.instanceId,
});
const logger = createOpenBotLogger("settings-agent-models-e2e");
const session = await connectToDevApp(instance.remoteDebuggingPort, logger, {
  expectedRendererPort: instance.rendererPort,
  ownerPid: instance.pid,
});
const page = session.page;
page.setDefaultTimeout(STEP_DEADLINE_MS);
const t = translateFor(resolveLocale("system", await page.evaluate(() => document.documentElement.lang)));
const pageErrors: string[] = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("console", (message) => {
  if (/Potential Infinite Loop|REACTIVITY_HALTED/.test(message.text())) pageErrors.push(message.text());
});

type SavedModel = Pick<ClientAgentSummary, "id" | "name" | "provider" | "model" | "reasoningEffort"> & {
  providerAccountId?: string | undefined;
};

const activeServer = (await page.evaluate(() => window.openbot.servers.list())).find((server) => server.active);
assert.ok(activeServer, "Select a server, then run the script again.");
const serverId = activeServer.id;

function savedModels(): Promise<SavedModel[]> {
  return page.evaluate(
    async (id) =>
      (await window.openbot.agent.listAgents(id)).map((agent) => {
        const next = agent.pendingRuntime ?? agent;
        return {
          id: agent.id,
          name: agent.name,
          provider: next.provider,
          model: next.model,
          reasoningEffort: next.reasoningEffort,
          providerAccountId: next.providerAccountId,
        };
      }),
    serverId,
  );
}

function runtimeKeys(models: readonly SavedModel[]): string[] {
  return models.map((item) => `${item.id} ${item.provider} ${item.model} ${item.reasoningEffort}`).sort();
}

async function waitForModels(expected: readonly string[]): Promise<void> {
  await page.waitForFunction(
    async ([id, keys]) => {
      const agents = await window.openbot.agent.listAgents(id);
      const saved = agents.map((agent) => {
        const next = agent.pendingRuntime ?? agent;
        return `${agent.id} ${next.provider} ${next.model} ${next.reasoningEffort}`;
      });
      return saved.sort().join("\n") === keys;
    },
    [serverId, expected.join("\n")] as const,
    { polling: 250 },
  );
}

const settingsTitle = () => page.getByRole("heading", { level: 1, name: t("app.settingsPage.title"), exact: true });
const agentsPanel = () => page.getByRole("tabpanel", { name: t("server.settings.agentDefaultsTitle"), exact: true });
const hubRow = () =>
  agentsPanel().getByRole("button", {
    name: t("settings.agentDefaults.open", { name: t("settings.agentModels.title") }),
    exact: true,
  });
const agentPicker = (name: string) =>
  agentsPanel().getByRole("button", { name: t("settings.agentModels.agentLabel", { name }) });

const openPicker = () => page.getByRole("dialog", { name: t("provider.picker.title"), exact: true });

async function closePickerWithEscape(): Promise<void> {
  await page.keyboard.press("Escape");
  await openPicker().waitFor({ state: "hidden" });
}

async function closeNotifications(): Promise<void> {
  const close = page.getByRole("button", { name: t("notification.toast.close"), exact: true });
  for (let open = await close.count(); open > 0; open = await close.count()) {
    await close.first().dispatchEvent("click");
    await page.waitForFunction(
      ([label, before]) => document.querySelectorAll(`button[aria-label="${label}"]`).length < before,
      [t("notification.toast.close"), open] as const,
    );
  }
}

async function openModelsPage(): Promise<void> {
  const whatsNew = page.getByRole("dialog", { name: t("update.whatsNew.title") });
  if (await whatsNew.isVisible())
    await whatsNew.getByRole("button", { name: t("update.whatsNew.done"), exact: true }).click();
  if (!(await settingsTitle().isVisible()))
    await page
      .getByRole("navigation", { name: t("app.rail.label"), exact: true })
      .getByRole("button", { name: t("app.rail.settings"), exact: true })
      .click();
  await settingsTitle().waitFor();
  const tab = page.getByRole("tab", { name: t("server.settings.agentDefaultsTitle"), exact: true });
  if (!(await tab.isVisible())) await page.locator(".settings-page-switch").click();
  await tab.click();
  await hubRow().click();
  await closeNotifications();
}

mkdirSync(OUT, { recursive: true });
const original = await savedModels();
const steps: Array<{ step: string; durationMs: number }> = [];
async function measured(step: string, run: () => Promise<void>): Promise<void> {
  const started = Date.now();
  await run();
  steps.push({ step, durationMs: Date.now() - started });
}

async function modelOfAgent(agentId: string): Promise<string | undefined> {
  return (await savedModels()).find((agent) => agent.id === agentId)?.model;
}

async function changeFromAnotherClient(
  agent: SavedModel,
  { model, reasoningEffort }: Pick<SavedModel, "model" | "reasoningEffort">,
): Promise<void> {
  const { provider } = agent;
  assert.ok(isKnownAgentProvider(provider));
  await page.evaluate(
    async ([input, id]) => {
      await window.openbot.agent.updateAgent(input, id);
    },
    [{ agentId: agent.id, provider, model, reasoningEffort }, serverId] as const,
  );
}

async function chooseInRow(agent: SavedModel, option: string): Promise<void> {
  const before = await modelOfAgent(agent.id);
  await agentPicker(agent.name).first().click();
  await openPicker().getByRole("option", { name: option, exact: true }).click();
  await page.waitForFunction(
    async ([id, agentId, model]) => {
      const saved = (await window.openbot.agent.listAgents(id)).find((item) => item.id === agentId);
      return saved !== undefined && (saved.pendingRuntime ?? saved).model !== model;
    },
    [serverId, agent.id, before] as const,
    { polling: 250 },
  );
  if (await openPicker().isVisible()) await closePickerWithEscape();
  assert.ok(await agentsPanel().isVisible(), "Escape in the picker closed the settings.");
}

async function rowOptions(agent: SavedModel): Promise<{ current: string; other: string }> {
  await agentPicker(agent.name).first().click();
  const optionName = (selected: boolean) =>
    openPicker().getByRole("option", { selected, disabled: false }).first().getAttribute("aria-label");
  const current = await optionName(true);
  const other = await optionName(false);
  assert.ok(current && other, "The picker needs two or more models.");
  await closePickerWithEscape();
  assert.ok(await agentsPanel().isVisible(), "Escape in the picker closed the settings.");
  return { current, other };
}

let row: { agent: string; from: string; to: string } | null = null;
let bulk: { title: string; changed: number } | null = null;
let dialogFollows: { before: string; after: string } | null = null;
let keptByUndo: string | null = null;
let otherModel: string | undefined;
try {
  assert.ok(original.length > 1, "The server needs two or more agents.");
  await measured("open the page", async () => {
    await openModelsPage();
    for (const agent of original) await agentPicker(agent.name).first().waitFor();
  });
  await measured("change one agent in its row", async () => {
    const [agent] = original;
    assert.ok(agent);
    const { current, other } = await rowOptions(agent);
    await chooseInRow(agent, other);
    otherModel = await modelOfAgent(agent.id);
    await chooseInRow(agent, current);
    assert.equal(await modelOfAgent(agent.id), agent.model, "The row did not put the old model back.");
    row = { agent: agent.name, from: current, to: other };
  });
  await measured("follow a change of another client in the open dialog", async () => {
    const [agent] = original;
    assert.ok(agent && otherModel);
    const sameModel = original.filter((item) => item.provider === agent.provider && item.model === agent.model).length;
    assert.ok(sameModel > 1, "Two or more agents must use the model of the first agent.");
    await agentsPanel()
      .getByRole("button", { name: t("settings.agentModels.changeAllLabel"), exact: true })
      .click();
    await page.getByRole("menu").getByRole("menuitem").nth(1).click();
    const dialog = page.getByRole("alertdialog");
    const confirmWith = (count: number) =>
      dialog.getByRole("button", { name: t("settings.agentModels.change", { count }), exact: true });
    await confirmWith(sameModel).waitFor();
    await changeFromAnotherClient(agent, { model: otherModel, reasoningEffort: agent.reasoningEffort });
    await confirmWith(sameModel - 1).waitFor();
    dialogFollows = {
      before: t("settings.agentModels.change", { count: sameModel }),
      after: t("settings.agentModels.change", { count: sameModel - 1 }),
    };
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await changeFromAnotherClient(agent, agent);
    await waitForModels(runtimeKeys(original));
  });
  await measured("change all agents", async () => {
    await agentsPanel()
      .getByRole("button", { name: t("settings.agentModels.changeAllLabel"), exact: true })
      .click();
    await page.getByRole("menu").getByRole("menuitem").first().click();
    const dialog = page.getByRole("alertdialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: t("settings.agentModels.newModel") }).click();
    await openPicker().getByRole("option", { selected: false, disabled: false }).first().click({ trial: true });
    await closePickerWithEscape();
    assert.ok(await dialog.isVisible(), "Escape in the picker closed the dialog.");
    const confirm = dialog.getByRole("button").last();
    const title = (await confirm.textContent())?.trim() ?? "";
    await confirm.click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: t("agent.hideUndo.action"), exact: true }).waitFor();
    const after = await savedModels();
    const before = new Set(runtimeKeys(original));
    const changed = runtimeKeys(after).filter((key) => !before.has(key)).length;
    assert.ok(changed > 0, "No agent changed.");
    assert.equal(title, t("settings.agentModels.change", { count: changed }), "The dialog named a different count.");
    bulk = { title, changed };
  });
  await measured("undo and keep a newer choice", async () => {
    const [agent, ...others] = original;
    assert.ok(agent);
    const target = (await savedModels()).find((item) => item.id === agent.id);
    assert.ok(target);
    const newer: SavedModel = { ...target, reasoningEffort: target.reasoningEffort === "low" ? "medium" : "low" };
    await changeFromAnotherClient(target, newer);
    await page.getByRole("button", { name: t("agent.hideUndo.action"), exact: true }).click();
    await waitForModels(runtimeKeys([newer, ...others]));
    keptByUndo = agent.name;
    await changeFromAnotherClient(agent, agent);
    await waitForModels(runtimeKeys(original));
  });
  assert.deepEqual(pageErrors, [], "The renderer reported an error while the models changed.");
} finally {
  const current = new Set(runtimeKeys(await savedModels()));
  const changed = original.flatMap(({ provider, ...agent }) =>
    isKnownAgentProvider(provider) && runtimeKeys([{ ...agent, provider }]).some((key) => !current.has(key))
      ? [{ ...agent, provider }]
      : [],
  );
  await page.evaluate(
    async ([agents, id]) => {
      for (const { id: agentId, provider, model, reasoningEffort, providerAccountId } of agents)
        await window.openbot.agent.updateAgent(
          { agentId, provider, model, reasoningEffort, ...(providerAccountId ? { providerAccountId } : {}) },
          id,
        );
    },
    [changed, serverId] as const,
  );
  const report = {
    port,
    instance: instance.service,
    server: activeServer.kind,
    agents: original.length,
    row,
    bulk,
    dialogFollows,
    keptByUndo,
    steps,
    restoredByScript: changed.map((agent) => agent.id),
    pageErrors,
  };
  writeFileSync(resolve(OUT, `report-${port}.json`), `${JSON.stringify(report, null, 2)}\n`);
  await session.close();
}
logger.info(`Changed and restored ${original.length} agents. Wrote ${resolve(OUT, `report-${port}.json`)}.`);
