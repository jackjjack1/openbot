import assert from "node:assert/strict";
import { resolve } from "node:path";
import { translateFor } from "@openbot/i18n";
import { argument, connectChannelE2e, waitFor, writeReport } from "./channel-e2e-support";

const NAME = "archived-routine-thread-reply-e2e";
const UI_WAIT_MS = 15_000;
const english = translateFor("en");
const agentId = argument("agent") ?? "";
assert.ok(agentId, "Pass --agent=<agent id> of an agent whose provider is signed in.");
const title = `Archived report ${crypto.randomUUID().slice(0, 8)}`;
const REPLY = `Reply with the single word ready (${title}). Do not use tools.`;

const report: { steps: string[]; screenshots: string[]; passed: boolean; error?: string } = {
  steps: [],
  screenshots: [],
  passed: false,
};
const session = await connectChannelE2e(NAME);
const { page } = session;
const routine = await page.evaluate(
  ([id, name]) =>
    window.openbot.agent.createRoutine({
      agentId: id,
      name,
      instruction: "Reply with the words report ready. Do not use tools.",
      active: false,
      timezone: "UTC",
      schedule: { kind: "hourly", minute: 0 },
      runIn: "thread",
    }),
  [agentId, title] as const,
);
const ref = { agentId, routineId: routine.id };

const readThread = async () => {
  const snapshot = await page.evaluate((id) => window.openbot.agent.listTasks(id), agentId);
  return snapshot.tasks.find((task) => task.routineId === routine.id);
};
const screenshot = async (name: string) => {
  const path = resolve(import.meta.dirname, `../.openbot-build/${NAME}-${name}.png`);
  await page.screenshot({ path });
  report.screenshots.push(path);
};

try {
  await page.evaluate((input) => window.openbot.agent.testRoutine(input), ref);
  const thread = await waitFor(
    page,
    "the unopened thread is archived after the run",
    readThread,
    (task) => task?.state === "closed" && task.routineThreadOpened === false,
  );
  assert.ok(thread);
  report.steps.push("the unopened thread is archived after the run");

  await page.evaluate((input) => window.openbot.agent.readTask(input), {
    agentId,
    taskId: thread.id,
    openingChat: true,
  } as const);
  assert.equal((await readThread())?.state, "closed");
  await page
    .getByRole("button", { name: english("app.rail.tasks"), exact: true })
    .first()
    .click();
  await page
    .locator(".tasks-page")
    .getByRole("button", { name: new RegExp(title) })
    .click();
  const box = page.getByRole("textbox", { name: english("conversation.threads.view.restorePlaceholder"), exact: true });
  await box.waitFor({ timeout: UI_WAIT_MS });
  assert.equal((await readThread())?.state, "closed");
  await screenshot("archived");
  report.steps.push("the archived thread opens with its message box and stays archived");

  await box.click();
  await page.keyboard.insertText(REPLY);
  await page.keyboard.press("Enter");
  await waitFor(page, "the reply restores the thread", readThread, (task) => task?.state !== "closed");
  await waitFor(
    page,
    "the reply reaches the thread",
    () => page.evaluate((input) => window.openbot.agent.readTask(input), { agentId, taskId: thread.id }),
    (conversation) => conversation.messages.some((message) => message.text.includes(REPLY)),
  );
  await screenshot("restored");
  report.steps.push("the first message restores the thread and is delivered");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  await screenshot("failure").catch(() => undefined);
} finally {
  const thread = await readThread().catch(() => undefined);
  if (thread) {
    const target = { agentId, taskId: thread.id };
    await page.evaluate((input) => window.openbot.agent.stopTask(input), target).catch(() => undefined);
    await waitFor(page, "the cleanup stop", readThread, (task) => task?.state !== "running").catch(() => undefined);
    await page.evaluate((input) => window.openbot.agent.deleteTask(input), target).catch(() => undefined);
  }
  await page.evaluate((input) => window.openbot.agent.deleteRoutine(input), ref).catch(() => undefined);
  writeReport(NAME, report);
  await session.close();
}

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) process.exitCode = 1;
