import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bloubAvatarProfile } from "@openbot/brand/bloub-avatar";
import { OPENCODE_DEFAULT_FREE_MODEL } from "@openbot/contracts/agent-providers";
import { AGENT_WELCOME_ITEM_TYPE, LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { translateFor } from "@openbot/i18n";
import { appLanguageOption } from "@openbot/i18n/languages";
import { ANDROID_PLAY_STORE_URL } from "@openbot/ui/features/mobile-app/android-play-store";
import { IOS_APP_STORE_URL } from "@openbot/ui/features/mobile-app/ios-app-store";
import { chromium, type Locator, type Page } from "playwright-core";
import { LEFT_PANEL_COLLAPSED_STORAGE_KEY, RAIL_PINS_STORAGE_KEY } from "../src/renderer/src/layout-constants";

const out = resolve(import.meta.dirname, "../.openbot-build/onboarding-e2e");
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const storybook = option("storybook");
assert.ok(storybook, "Pass --storybook=<url> with the URL from bun run storybook.");
const executablePath = option("browser-executable");
const only = option("only");
const [shard = 1, shards = 1] = (option("shard") ?? "1/1").split("/").map(Number);
assert.ok(shard >= 1 && shard <= shards, "Pass --shard=<number>/<total>, such as --shard=1/3.");
const suffix = shards > 1 ? `-${shard}` : "";
let scenario = 0;
const t = translateFor("en");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const choice = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const select = (page: Page, name: string) => choice(page, name).click();
const roster = (page: Page) => page.evaluate(() => window.openbot.agent.listAgents());
async function specialistShapes(page: Page) {
  const agents = (await roster(page)).filter((agent) => agent.name !== "OpenBot");
  return Object.fromEntries(
    agents.map((agent) => [agent.name, bloubAvatarProfile(agent.avatarSeed, agent.avatarHue).shape]),
  );
}
const setup = (page: Page) => page.evaluate(() => window.openbot.getSetupState());
const pins = (page: Page) => page.evaluate(() => window.openbot.agent.getSidebarPins());
const nameField = (page: Page) => page.getByRole("textbox", { name: t("onboarding.chat.name") });
const suggestedAgents = (page: Page) =>
  page.getByRole("group", { name: t("onboarding.history.question"), exact: true });
function observeHistory(page: Page) {
  return page.evaluateHandle(() => {
    const calls: string[] = [];
    const analyze = window.openbot.analyzeSetupHistory;
    window.openbot.analyzeSetupHistory = async (provider) => {
      calls.push(provider);
      return analyze(provider);
    };
    return calls;
  });
}
function delayCodexHistory(page: Page) {
  return page.evaluateHandle(() => {
    const analyze = window.openbot.analyzeSetupHistory;
    const wait = Promise.withResolvers<void>();
    const calls: string[] = [];
    let response: ReturnType<typeof analyze> | undefined;
    window.openbot.analyzeSetupHistory = (provider) => {
      calls.push(provider);
      if (provider !== "codex") return analyze(provider);
      response = wait.promise.then(() => analyze(provider));
      return response;
    };
    return {
      calls,
      async release() {
        wait.resolve();
        await response;
        await new Promise<void>((done) => requestAnimationFrame(() => done()));
      },
    };
  });
}
const signInCode = (page: Page) => page.getByRole("img", { name: t("settings.mobileConnect.qrLabel") });
const analyticsBox = (page: Page, checked: boolean) =>
  page.getByRole("checkbox", { name: t("onboarding.consent.analyticsTitle"), exact: true, checked });
const analyticsEnabled = (page: Page) =>
  page.evaluate(async () => (await window.openbot.getAnalyticsPreference()).enabled);
const customAnswer = (page: Page, question: string) =>
  page.getByRole("textbox", { name: t("prompt.question.customAnswerFor", { question }), exact: true });
const firstQuestion = (page: Page, name?: string) =>
  page.getByRole("radiogroup", {
    name: name ? t("onboarding.chat.nextNamed", { name }) : t("onboarding.chat.first"),
    exact: true,
  });
const composer = (page: Page) =>
  page.getByRole("textbox", { name: t("composer.placeholder.message", { name: "OpenBot" }) });
const openInbox = (page: Page) =>
  page.getByRole("radio", { name: t("agent.dock.openPage", { title: t("app.rail.email") }) });
const chatWith = (page: Page, name: string) => page.getByRole("radio", { name: t("agent.dock.chatWith", { name }) });
const specialistQuestion = (page: Page) =>
  page.getByRole("radiogroup", { name: t("onboarding.chat.agent.question"), exact: true });
async function openSpecialist(page: Page, name: string) {
  await chatWith(page, name).click();
  await page.getByRole("textbox", { name: t("composer.placeholder.message", { name }) }).waitFor();
  await page.getByRole("heading", { name: t("onboarding.chat.agent.hello", { name }), exact: true }).waitFor();
  assert.equal(await specialistQuestion(page).getByRole("radio").count(), 3);
  assert.equal(await firstQuestion(page, "Alex").count(), 0);
}
const free = (page: Page) => select(page, t("onboarding.chat.plans.free"));
const open = (page: Page) => button(page, t("onboarding.action.open")).click();
const retry = (page: Page) => button(page, t("common.retry")).click();
const report: { passed: boolean; steps: string[]; failures: { label: string; error: string }[] } = {
  passed: false,
  steps: [],
  failures: [],
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });

async function run(
  label: string,
  story: string,
  test: (page: Page) => Promise<void>,
  width = 1280,
  recording?: string,
) {
  if (only && !new RegExp(only, "u").test(label)) return;
  if (scenario++ % shards !== shard - 1) return;
  const viewport = { width, height: 800 };
  const page = await browser.newPage({
    viewport,
    reducedMotion: "reduce",
    ...(recording && { recordVideo: { dir: resolve(out, "recording"), size: viewport } }),
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/REACTIVITY_HALTED|STRICT_READ_UNTRACKED/u.test(message.text())) errors.push(message.text());
  });
  page.setDefaultTimeout(20_000);
  try {
    process.stdout.write(`- ${label}\n`);
    const storyId = story.includes("--") ? story : `app--${story}`;
    await page.goto(`${storybook}/iframe.html?id=${storyId}&viewMode=story`, {
      waitUntil: "domcontentloaded",
      timeout: 90_000,
    });
    if (story === "playground") {
      await page.waitForFunction(() => window.openbot !== undefined, undefined, { timeout: 90_000 });
      await test(page);
      assert.deepEqual(errors, []);
      report.steps.push(label);
      return;
    }
    const title =
      story === "first-launch"
        ? t("account.language.title")
        : story === "onboarding" || story === "first-run-on-joined-server"
          ? t("onboarding.existing.title")
          : t("onboarding.chat.title");
    await page.getByRole("heading", { name: title }).waitFor({ timeout: 90_000 });
    await test(page);
    assert.deepEqual(errors, []);
    report.steps.push(label);
  } catch (error) {
    const number = report.failures.length + 1;
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
    report.failures.push({ label, error: detail });
    process.stdout.write(`FAILED ${label}\n${detail}\n`);
    await page.screenshot({ path: resolve(out, `failure${suffix}-${number}.png`) });
  } finally {
    await page.close();
    if (recording) {
      await page.video()?.saveAs(resolve(out, recording));
      await page.video()?.delete();
    }
  }
}

const weeklySkip = (tr = t) => tr("onboarding.chat.weekly.skip");
const weeklyQuestion = (page: Page, tr = t) =>
  page.getByRole("radiogroup", { name: tr("onboarding.chat.weekly.question"), exact: true });

async function choosePhone(page: Page, phone = t("onboarding.chat.phone.no")) {
  await page.getByRole("radio", { name: phone, exact: true }).waitFor();
  assert.equal(await suggestedAgents(page).count(), 0);
  assert.equal(await page.getByRole("textbox").count(), 0);
  await select(page, phone);
}

async function extras(page: Page, topic = weeklySkip(), phone = t("onboarding.chat.phone.no"), tr = t) {
  await weeklyQuestion(page, tr).waitFor();
  assert.equal(await suggestedAgents(page).count(), 0);
  await select(page, topic);
  await choosePhone(page, phone);
}

async function backTo(page: Page, target: Locator) {
  while (!(await target.isVisible())) await button(page, t("common.back")).click();
}

const messages = (page: Page, id: string) =>
  page.evaluate(async (agentId) => (await window.openbot.agent.readConversation(agentId)).messages, id);

async function waitForSent(page: Page, id: string, text: string) {
  await page.waitForFunction(
    async ({ id, text }) =>
      (await window.openbot.agent.readConversation(id)).messages.some(
        (item) => item.author === "user" && item.text === text,
      ),
    { id, text },
  );
}

const notifyQuestion = (page: Page) =>
  page.getByRole("radiogroup", { name: t("onboarding.chat.notify.question"), exact: true });
const weeklyReview = (page: Page, name: string) => choice(page, t("onboarding.chat.weekly.review", { name }));
const savedChat = (page: Page) => page.evaluate(() => localStorage.getItem("openbot:first-chat"));

async function phoneActions(page: Page) {
  return page.evaluateHandle(() => {
    const calls = { opened: "", copied: "", created: 0, cancelled: 0 };
    window.openbot.openUrl = async (url) => {
      calls.opened = url;
    };
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (url: string) => {
          calls.copied = url;
        },
      },
    });
    const auth = window.openbot.auth;
    const create = auth.createMobileConnect;
    auth.createMobileConnect = async () => {
      calls.created += 1;
      return create();
    };
    auth.cancelMobileConnect = async () => {
      calls.cancelled += 1;
    };
    return calls;
  });
}

async function checkPhoneInstall(
  page: Page,
  platform: string,
  url: string,
  calls: Awaited<ReturnType<typeof phoneActions>>,
) {
  const qrLabel =
    url === IOS_APP_STORE_URL
      ? t("settings.mobileConnect.iosApp.qrLabel")
      : t("settings.mobileConnect.androidApp.qrLabel");
  await page.getByRole("img", { name: qrLabel }).locator("img").waitFor();
  assert.equal(await signInCode(page).count(), 0);
  assert.equal(await button(page, t("onboarding.action.open")).count(), 0);
  await page.getByRole("heading", { name: t("onboarding.chat.phone.install", { platform }), exact: true }).waitFor();
  const store = url === IOS_APP_STORE_URL ? t("onboarding.chat.phone.appStore") : t("onboarding.chat.phone.googlePlay");
  await button(page, store).click();
  await button(page, t("settings.mobileConnect.app.copyLink")).click();
  await button(page, t("settings.mobileConnect.app.linkCopied")).waitFor();
  assert.deepEqual(await calls.jsonValue(), { opened: url, copied: url, created: 0, cancelled: 0 });
}

const goal = (page: Page, label: string) => page.getByRole("checkbox", { name: label });

async function chooseGoals(page: Page, labels: string[], tr = t) {
  await page.getByRole("group", { name: tr("onboarding.chat.work.question"), exact: true }).waitFor();
  for (const label of labels) await goal(page, label).check();
  await button(page, tr("common.continue")).click();
}

async function answerProfile(page: Page, ...labels: string[]) {
  await chooseGoals(page, labels);
  await nameField(page).fill("Alex");
  await nameField(page).press("Enter");
}

async function interview(page: Page, ...labels: string[]) {
  await answerProfile(page, ...labels);
  await extras(page);
}

async function uncheckedSuggestions(page: Page) {
  const ideas = suggestedAgents(page);
  await ideas.waitFor();
  const progress = page.getByRole("progressbar");
  assert.equal(await progress.getAttribute("aria-valuenow"), await progress.getAttribute("aria-valuemax"));
  assert.equal(await button(page, t("onboarding.chat.skip")).count(), 0);
  assert.equal(await page.locator(".setup-next").getByRole("status").count(), 0);
  assert.equal(await button(page, t("prompt.question.skip")).count(), 0);
  assert.equal(await ideas.getByRole("checkbox").count(), 3);
  assert.equal(await ideas.getByRole("checkbox", { checked: true }).count(), 0);
  return ideas;
}

async function subscription(page: Page) {
  await select(page, "Claude");
  await page.getByText(t("onboarding.chat.connected", { provider: "Claude" }), { exact: true }).waitFor();
}

async function failSave(page: Page) {
  const originalPins = await pins(page);
  const originalRail = await page.evaluate((key) => localStorage.getItem(key), RAIL_PINS_STORAGE_KEY);
  await page.evaluate(() => {
    const save = window.openbot.saveSetup;
    window.openbot.saveSetup = async () => {
      window.openbot.saveSetup = save;
      throw new Error("Could not save setup.");
    };
  });
  await open(page);
  await page.getByRole("alert").waitFor();
  assert.equal((await setup(page)).completed, false);
  assert.deepEqual(await pins(page), originalPins);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), RAIL_PINS_STORAGE_KEY), originalRail);
}

async function checkChat(page: Page, interest: string) {
  await composer(page).waitFor();
  const main = (await roster(page)).find((agent) => agent.setupGuide);
  assert.ok(main?.avatarUrl);
  assert.equal(main.name, "OpenBot");
  assert.equal(main.title, "");
  const state = await setup(page);
  assert.ok(state.completed);
  assert.equal(main.provider, state.preferredProvider);
  if (main.provider === "opencode") assert.equal(main.model, state.preferredModel);
  const file = await page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), main.id);
  assert.ok(file.text.includes("Alex") && file.text.includes(interest));
  assert.ok((await pins(page)).items.some((pin) => pin.kind === "agent" && pin.id === main.id));
  const history = await page.evaluate((id) => window.openbot.agent.readConversation(id), main.id);
  assert.equal(
    history.messages.filter((entry) => entry.author === "user" && entry.itemType !== AGENT_WELCOME_ITEM_TYPE).length,
    0,
  );
  assert.ok(!history.messages.some((entry) => entry.text.includes("Alex")));
  assert.ok(!(await page.locator("body").innerText()).includes("private setup message"));
  return main;
}

try {
  await run(
    "Check Claude Code automatically after connection and keep only the chosen agents on retry",
    "new-workspace",
    async (page) => {
      const calls = await observeHistory(page);
      await page.getByText(t("onboarding.history.privacy"), { exact: true }).waitFor();
      assert.deepEqual(await calls.jsonValue(), []);
      await subscription(page);
      assert.deepEqual(await calls.jsonValue(), ["claude"]);
      await chooseGoals(page, [t("onboarding.chat.goals.report.label")]);
      await nameField(page).fill("Alex");
      assert.equal(await page.getByRole("checkbox").count(), 0);
      await nameField(page).press("Enter");
      await extras(page);
      const ideas = await uncheckedSuggestions(page);
      assert.deepEqual(await calls.jsonValue(), ["claude"]);
      const pixel = ideas.getByRole("checkbox", { name: /Pixel.*Figma.*React/ });
      assert.equal(await ideas.getByRole("checkbox", { name: /Quill/ }).count(), 0);
      const penny = ideas.getByRole("checkbox", { name: /Penny/ });
      await pixel.press("Space");
      await button(page, t("common.back")).click();
      await select(page, t("onboarding.chat.phone.no"));
      assert.ok(await pixel.isChecked());
      await penny.check();
      await page.screenshot({ path: resolve(out, "selected-agents.png") });
      assert.equal((await roster(page)).length, 0);
      await failSave(page);
      const created = await roster(page);
      assert.deepEqual(created.map((item) => item.name).sort(), ["OpenBot", "Penny", "Pixel"]);
      const design = created.find((item) => item.name === "Pixel");
      assert.ok(design);
      const profile = await page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), design.id);
      assert.match(profile.text, /Figma and React/);
      assert.ok(!profile.text.includes("GitHub"));
      await page.evaluate(
        ({ agentId, expected }) =>
          window.openbot.agent.saveAgentInstructions({ agentId, expected, text: "My own design instructions" }),
        { agentId: design.id, expected: profile.text },
      );
      await retry(page);
      await checkChat(page, t("onboarding.chat.goals.report.label"));
      assert.deepEqual((await roster(page)).map((item) => item.id).sort(), created.map((item) => item.id).sort());
      assert.deepEqual(await specialistShapes(page), { Pixel: "poulpe", Penny: "meduse" });
      assert.equal(
        (await page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), design.id)).text,
        "My own design instructions",
      );
      assert.deepEqual(await calls.jsonValue(), ["claude"]);
      await chatWith(page, "Penny").waitFor();
      await firstQuestion(page, "Alex").getByText(t("onboarding.history.design"), { exact: true }).waitFor();
      const quiet = (await roster(page)).filter((item) => !item.setupGuide);
      assert.equal(quiet.length, 2);
      for (const agent of quiet) assert.deepEqual(await messages(page, agent.id), []);
      await openSpecialist(page, "Pixel");
      await page.getByRole("main").getByText(design.description, { exact: true }).waitFor();
      await page.screenshot({ path: resolve(out, "quiet-agent.png") });
      const draft = page.getByRole("textbox", { name: t("composer.placeholder.message", { name: "Pixel" }) });
      await draft.fill("My own words");
      await specialistQuestion(page).waitFor();
      await draft.fill("");
      assert.deepEqual(await messages(page, design.id), []);
      const task = t("onboarding.chat.design.website");
      await specialistQuestion(page).getByRole("radio", { name: task, exact: true }).click();
      await waitForSent(page, design.id, t("onboarding.chat.own.starter", { task }));
      await specialistQuestion(page).waitFor({ state: "detached" });
      const sent = (await messages(page, design.id)).filter((item) => item.author === "user");
      assert.equal(sent.length, 1);
      const sales = quiet.find((item) => item.name === "Penny");
      assert.ok(sales);
      await page
        .getByRole("button", { name: /^Penny\b/ })
        .first()
        .click();
      await page.getByRole("heading", { name: t("onboarding.chat.agent.hello", { name: "Penny" }) }).waitFor();
      await specialistQuestion(page)
        .getByRole("radio", { name: t("onboarding.chat.sales.invoices") })
        .waitFor();
      await button(page, t("prompt.question.skip")).click();
      await specialistQuestion(page).waitFor({ state: "detached" });
      assert.deepEqual(await messages(page, sales.id), []);
    },
  );

  await run(
    "Move the picked first task into the chat and close the skipped one",
    "new-workspace",
    async (page) => {
      await subscription(page);
      await interview(page, t("onboarding.chat.goals.report.label"));
      const ideas = await uncheckedSuggestions(page);
      for (const idea of await ideas.getByRole("checkbox").all()) await idea.check();
      await open(page);
      await openSpecialist(page, "Pixel");
      const pixel = (await roster(page)).find((item) => item.name === "Pixel");
      const other = (await roster(page)).find((item) => !["OpenBot", "Pixel", "Penny"].includes(item.name));
      assert.ok(pixel && other);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const moved = await page.evaluateHandle(() => {
        const motions: string[] = [];
        const scope: HTMLElement & { startViewTransition?: Document["startViewTransition"] } = HTMLElement.prototype;
        const start = scope.startViewTransition;
        if (!start) return motions;
        scope.startViewTransition = function (options) {
          const transition = start.call(this, options);
          transition.ready.then(
            () => motions.push("ready"),
            (error: unknown) => motions.push(String(error)),
          );
          return transition;
        };
        return motions;
      });
      await page.evaluate(() => {
        const later = window.setTimeout.bind(window);
        const mockReplyDelay = 80;
        Object.assign(window, {
          setTimeout: (done: () => void, delay?: number) => later(done, delay === mockReplyDelay ? 2_500 : delay),
        });
      });
      const task = t("onboarding.chat.design.website");
      const text = t("onboarding.chat.own.starter", { task });
      await choice(page, task).click();
      await waitForSent(page, pixel.id, text);
      await specialistQuestion(page).waitFor({ state: "detached" });
      await page
        .getByRole("heading", { name: t("onboarding.chat.agent.hello", { name: "Pixel" }), exact: true })
        .waitFor({ state: "detached" });
      await page.getByRole("main").getByText(task, { exact: true }).waitFor();
      await page.getByRole("region", { name: t("chat.activity.current") }).waitFor();
      assert.equal((await messages(page, pixel.id)).filter((item) => item.author === "user").length, 1);
      await page
        .getByRole("button", { name: /^Penny\b/ })
        .first()
        .click();
      await specialistQuestion(page).waitFor();
      await button(page, t("prompt.question.skip")).click();
      await specialistQuestion(page).waitFor({ state: "detached" });
      await page.getByRole("heading", { name: t("onboarding.chat.agent.hello", { name: "Penny" }) }).waitFor();
      const draft = page.getByRole("textbox", { name: t("composer.placeholder.message", { name: "Penny" }) });
      await draft.press("H");
      await page
        .getByRole("button", { name: new RegExp(`^${other.name}\\b`) })
        .first()
        .click();
      await specialistQuestion(page).waitFor();
      assert.deepEqual(await moved.jsonValue(), ["ready", "ready"]);
    },
    1280,
    "first-task.webm",
  );

  await run("Use a background result that arrives during the phone step", "new-workspace", async (page) => {
    const pending = await delayCodexHistory(page);
    await select(page, "ChatGPT");
    await goal(page, t("onboarding.chat.goals.shop.label")).waitFor();
    assert.deepEqual(await pending.evaluate((state) => state.calls), ["codex"]);
    await answerProfile(page, t("onboarding.chat.goals.shop.label"));
    const platform = t("sidebar.mobileApp.iphone");
    await extras(page, weeklySkip(), platform);
    const install = page.getByRole("heading", { name: t("onboarding.chat.phone.install", { platform }) });
    await install.waitFor();
    await pending.evaluate((state) => state.release());
    assert.equal(await suggestedAgents(page).count(), 0);
    assert.ok(await install.isVisible());
    await button(page, t("onboarding.chat.phone.no")).click();
    const ideas = await uncheckedSuggestions(page);
    await ideas
      .getByRole("checkbox")
      .first()
      .and(ideas.getByRole("checkbox", { name: /Cargo/ }))
      .check();
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.shop.label"));
    assert.deepEqual((await roster(page)).map((item) => item.name).sort(), ["Cargo", "OpenBot"]);
    await choice(page, t("onboarding.chat.phone.install", { platform })).waitFor();
    assert.deepEqual(await pending.evaluate((state) => state.calls), ["codex"]);
  });

  await run("Keep the last question and choices stable when history arrives late", "new-workspace", async (page) => {
    const pending = await delayCodexHistory(page);
    await select(page, "ChatGPT");
    const task = "Fix bugs in my software";
    await customAnswer(page, t("onboarding.chat.work.question")).fill(task);
    await interview(page);
    const ideas = await uncheckedSuggestions(page);
    await page.getByText(t("onboarding.history.goal")).waitFor();
    const labels = await ideas.innerText();
    await pending.evaluate((state) => state.release());
    assert.equal(await ideas.innerText(), labels);
    await ideas.getByRole("checkbox", { name: /Kit/ }).check();
    await open(page);
    await checkChat(page, task);
    assert.deepEqual((await roster(page)).map((item) => item.name).sort(), ["Kit", "OpenBot"]);
    assert.deepEqual(await pending.evaluate((state) => state.calls), ["codex"]);
  });

  await run("Skip a slow Codex check and open the chat before it finishes", "new-workspace", async (page) => {
    const pending = await delayCodexHistory(page);
    await select(page, "ChatGPT");
    await interview(page, t("onboarding.chat.goals.customers.label"));
    await page.getByText(t("onboarding.history.goal")).waitFor();
    await uncheckedSuggestions(page);
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.customers.label"));
    await pending.evaluate((state) => state.release());
    assert.deepEqual(await pending.evaluate((state) => state.calls), ["codex"]);
    assert.deepEqual(
      (await roster(page)).map((item) => item.name),
      ["OpenBot"],
    );
  });

  await run("Ignore an old history result after switching from Codex to Claude", "new-workspace", async (page) => {
    const pending = await delayCodexHistory(page);
    await select(page, "ChatGPT");
    await goal(page, t("onboarding.chat.goals.customers.label")).waitFor();
    await button(page, t("common.back")).click();
    await subscription(page);
    await interview(page, t("onboarding.chat.goals.customers.label"));
    const ideas = await uncheckedSuggestions(page);
    const design = ideas.getByRole("checkbox", { name: /Pixel/ });
    await design.check();
    await pending.evaluate((state) => state.release());
    await button(page, t("common.back")).click();
    await select(page, t("onboarding.chat.phone.no"));
    assert.ok(await design.isChecked());
    assert.deepEqual(await pending.evaluate((state) => state.calls), ["codex", "claude"]);
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.customers.label"));
    assert.deepEqual((await roster(page)).map((item) => item.name).sort(), ["OpenBot", "Pixel"]);
  });

  await run(
    "Select all three Gemini agents and keep the weekly review in a narrow window",
    "new-workspace-with-gemini",
    async (page) => {
      const calls = await observeHistory(page);
      await select(page, "Gemini");
      const task = "Research new suppliers";
      await customAnswer(page, t("onboarding.chat.work.question")).fill(task);
      const topic = t("onboarding.chat.research.products");
      await answerProfile(page);
      await extras(page, topic);
      const group = await uncheckedSuggestions(page);
      assert.deepEqual(await calls.jsonValue(), ["antigravity"]);
      await group.getByRole("checkbox", { name: /Delta.*Google Sheets/ }).check();
      await group.getByRole("checkbox", { name: /Atlas.*Google Docs/ }).check();
      await group.getByRole("checkbox", { name: /Relay.*Gmail/ }).check();
      await open(page);
      await checkChat(page, task);
      assert.deepEqual((await roster(page)).map((item) => item.name).sort(), ["Atlas", "Delta", "OpenBot", "Relay"]);
      assert.deepEqual(await specialistShapes(page), { Atlas: "meduse", Delta: "carre", Relay: "fantome" });
      await choice(page, t("onboarding.chat.weekly.review", { name: topic })).waitFor();
      await choice(page, t("onboarding.chat.weekly.once")).waitFor();
      await openSpecialist(page, "Atlas");
    },
    380,
  );

  await run("Pin Email and show the inbox before the chosen agents", "new-workspace", async (page) => {
    await select(page, "ChatGPT");
    await interview(page, t("onboarding.chat.goals.customers.label"));
    const ideas = await uncheckedSuggestions(page);
    for (const name of ["Patch", "Quinn", "Relay"]) await ideas.getByRole("checkbox", { name }).check();
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.customers.label"));
    await openInbox(page).waitFor();
    assert.deepEqual(await specialistShapes(page), { Patch: "poulpe", Quinn: "carre", Relay: "fantome" });
    await button(page, t("app.rail.email")).waitFor();
    for (const name of ["Relay", "Patch"]) await chatWith(page, name).waitFor();
    await openSpecialist(page, "Patch");
  });

  await run(
    "Give three similar suggestions different characters and keep them on Back",
    "new-workspace",
    async (page) => {
      await page.evaluate(() => {
        window.openbot.analyzeSetupHistory = async () => ({
          requests: 9,
          matches: [
            { role: "design", count: 4, tools: ["Figma"] },
            { role: "debug", count: 3, tools: ["Python"] },
            { role: "write", count: 2, tools: ["Notion"] },
          ],
        });
      });
      await subscription(page);
      const task = "Write a letter to my landlord";
      await customAnswer(page, t("onboarding.chat.work.question")).fill(task);
      await answerProfile(page);
      await extras(page);
      const cards = suggestedAgents(page);
      for (const name of ["Pixel", "Patch", "Quill"]) await cards.getByRole("checkbox", { name }).check();
      await button(page, t("common.back")).click();
      await choosePhone(page);
      await cards.waitFor();
      assert.equal(await cards.getByRole("checkbox", { checked: true }).count(), 3);
      await open(page);
      await checkChat(page, task);
      assert.deepEqual(await specialistShapes(page), { Pixel: "poulpe", Patch: "fantome", Quill: "nuage" });
    },
  );

  await run("Use the goal and a related Python agent when Codex has one common task", "new-workspace", async (page) => {
    await page.evaluate(() => {
      window.openbot.analyzeSetupHistory = async () => ({
        requests: 9,
        matches: [{ role: "debug", count: 6, tools: ["Python"] }],
      });
    });
    await select(page, "ChatGPT");
    const task = "Fix bugs in my software";
    await customAnswer(page, t("onboarding.chat.work.question")).fill(task);
    await answerProfile(page);
    await extras(page);
    await page.getByText(t("onboarding.history.mixed", { provider: "Codex" })).waitFor();
    const ideas = suggestedAgents(page);
    assert.equal(await ideas.getByRole("checkbox").count(), 3);
    await ideas.getByRole("checkbox", { name: /Patch.*Python/ }).waitFor();
    await ideas.getByRole("checkbox", { name: /Kit/ }).waitFor();
    assert.equal(
      await ideas.getByTitle(t("onboarding.history.evidence", { provider: "Codex", matches: "6", total: "9" })).count(),
      1,
    );
    await ideas.getByRole("checkbox", { name: /Quinn.*Python/ }).check();
    await open(page);
    await checkChat(page, task);
    const saved = await roster(page);
    assert.deepEqual(saved.map((item) => item.name).sort(), ["OpenBot", "Quinn"]);
    const tester = saved.find((item) => item.name === "Quinn");
    assert.ok(tester);
    const profile = await page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), tester.id);
    assert.match(profile.text, /Python/);
    assert.match(profile.text, /highest-risk paths/);
    await openSpecialist(page, "Quinn");
  });

  await run("Clear a selection and skip suggestions without a second check on Back", "new-workspace", async (page) => {
    const calls = await observeHistory(page);
    await subscription(page);
    await interview(page, t("onboarding.chat.goals.customers.label"));
    const ideas = suggestedAgents(page);
    const design = ideas.getByRole("checkbox", { name: /Pixel/ });
    await design.check();
    await design.uncheck();
    await design.check();
    await backTo(page, nameField(page));
    await nameField(page).press("Enter");
    await extras(page);
    assert.ok(await design.isChecked());
    await design.uncheck();
    await uncheckedSuggestions(page);
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.customers.label"));
    assert.deepEqual(await calls.jsonValue(), ["claude"]);
    assert.deepEqual(
      (await roster(page)).map((item) => item.name),
      ["OpenBot"],
    );
  });

  await run(
    "Retry a failed history check and offer goal-based agents when history is empty",
    "new-workspace",
    async (page) => {
      const calls = await page.evaluateHandle(() => {
        const calls: string[] = [];
        window.openbot.analyzeSetupHistory = async (id) => {
          calls.push(id);
          if (calls.length === 1) throw new Error("Cannot read local history");
          return { requests: 0, matches: [] };
        };
        return calls;
      });
      await select(page, "ChatGPT");
      await interview(page, t("onboarding.chat.goals.customers.label"));
      await page.getByText(t("onboarding.history.failed")).waitFor();
      await suggestedAgents(page).getByRole("checkbox", { name: /Quill/ }).check();
      await button(page, t("common.retry")).click();
      await page.getByText(t("onboarding.history.goal")).waitFor();
      assert.deepEqual(await calls.jsonValue(), ["codex", "codex"]);
      assert.equal(await suggestedAgents(page).getByRole("checkbox").count(), 3);
      assert.equal(await suggestedAgents(page).getByRole("checkbox", { checked: true }).count(), 0);
      await suggestedAgents(page).getByRole("checkbox", { name: /Quill/ }).check();
      await backTo(page, choice(page, t("onboarding.chat.plans.free")));
      await subscription(page);
      await chooseGoals(page, [t("onboarding.chat.goals.customers.label")]);
      await nameField(page).press("Enter");
      await extras(page);
      await uncheckedSuggestions(page);
      await open(page);
      await checkChat(page, t("onboarding.chat.goals.customers.label"));
      assert.deepEqual(await calls.jsonValue(), ["codex", "codex", "claude"]);
      assert.equal((await roster(page)).length, 1);
    },
  );

  await run(
    "Do not ask for a weekly task without access to routines",
    "setup-firstrunflow--limited-access",
    async (page) => {
      await free(page);
      await chooseGoals(page, [t("onboarding.chat.goals.customers.label")]);
      await nameField(page).press("Enter");
      await choosePhone(page);
      await uncheckedSuggestions(page);
      await button(page, t("onboarding.action.open")).waitFor();
      await button(page, t("common.back")).click();
      await button(page, t("common.back")).click();
      await nameField(page).waitFor();
      assert.equal(await weeklyQuestion(page).count(), 0);
    },
  );

  await run("Review, cancel and save one weekly shop routine", "new-workspace", async (page) => {
    await free(page);
    await answerProfile(page, t("onboarding.chat.goals.shop.label"));
    const topic = t("onboarding.chat.shop.slow");
    await select(page, topic);
    await choice(page, t("onboarding.chat.phone.no")).waitFor();
    await button(page, t("common.back")).click();
    assert.ok(await choice(page, topic).isChecked());
    await select(page, topic);
    await choosePhone(page);
    await uncheckedSuggestions(page);
    await open(page);
    const main = await checkChat(page, t("onboarding.chat.goals.shop.label"));
    const routines = () =>
      page.evaluate(
        ({ id, serverId }) => window.openbot.events.listRoutines({ owner: { kind: "agent", id } }, serverId),
        { id: main.id, serverId: LOCAL_SERVER_ID },
      );
    const review = choice(page, t("onboarding.chat.weekly.review", { name: topic }));
    const instruction = page.getByRole("textbox", { name: t("routine.settings.instruction"), exact: true });
    const title = page.getByPlaceholder(t("routine.settings.namePlaceholder"), { exact: true });
    const expected = t("onboarding.chat.shop.instruction", { topic });
    await review.waitFor();
    await choice(page, t("onboarding.chat.weekly.once")).waitFor();
    await button(page, t("app.rail.schedule")).waitFor();
    assert.equal((await routines()).length, 0);
    await review.click();
    assert.equal(await title.inputValue(), topic);
    assert.equal(await instruction.inputValue(), expected);
    await page.getByText(t("routine.kind.weekly"), { exact: true }).waitFor();
    assert.equal((await routines()).length, 0);
    await button(page, t("common.cancel")).click();
    await instruction.waitFor({ state: "hidden" });
    assert.equal((await routines()).length, 0);
    await review.click();
    assert.equal(await instruction.inputValue(), expected);
    await title.fill("Slow products");
    await button(page, t("common.cancel")).click();
    await button(page, t("routine.settings.keepEditing")).click();
    assert.equal(await title.inputValue(), "Slow products");
    await button(page, t("common.save")).click();
    await button(page, t("routine.settings.testRun")).waitFor();
    await review.waitFor({ state: "hidden" });
    const saved = await routines();
    assert.equal(saved.length, 1);
    assert.equal(saved[0]?.active, true);
    assert.equal(saved[0]?.name, "Slow products");
    assert.equal(saved[0]?.instruction, expected);
    assert.deepEqual(saved[0]?.trigger, { kind: "schedule", schedule: { kind: "weekly", weekday: 1, time: "09:00" } });
    assert.equal(
      await composer(page)
        .innerText()
        .then((text) => text.trim()),
      "",
    );
    await page.screenshot({ path: resolve(out, "weekly-saved.png") });
  });

  await run(
    "Keep compatible answers and reset a topic when the goal changes",
    "new-workspace",
    async (page) => {
      const back = button(page, t("common.back"));
      await free(page);
      await answerProfile(page, t("onboarding.chat.goals.customers.label"));
      const field = customAnswer(page, t("onboarding.chat.weekly.question"));
      await field.fill("Questions from my clients");
      await back.click();
      await button(page, t("common.continue")).click();
      assert.equal(await field.inputValue(), "Questions from my clients");
      await field.press("Enter");
      await choice(page, t("onboarding.chat.phone.no")).waitFor();
      await back.click();
      assert.equal(await field.inputValue(), "Questions from my clients");
      const email = goal(page, t("onboarding.chat.goals.customers.label"));
      await backTo(page, email);
      assert.ok(await email.isChecked());
      await email.uncheck();
      await chooseGoals(page, [t("onboarding.chat.goals.report.label")]);
      assert.equal(await nameField(page).inputValue(), "Alex");
      await nameField(page).press("Enter");
      await weeklyQuestion(page).waitFor();
      assert.equal(await field.inputValue(), "");
      const name = t("onboarding.chat.sales.invoices");
      await select(page, name);
      await choice(page, t("onboarding.chat.phone.no")).waitFor();
      await back.click();
      assert.ok(await choice(page, name).isChecked());
      await extras(page);
      await uncheckedSuggestions(page);
      await open(page);
      await checkChat(page, t("onboarding.chat.goals.report.label"));
      await button(page, t("app.rail.library")).waitFor();
      assert.equal(await weeklyReview(page, name).count(), 0);
      assert.equal(await button(page, t("app.rail.schedule")).count(), 0);
      assert.equal(await button(page, t("app.rail.email")).count(), 0);
    },
    380,
  );

  await run(
    "Show progress while creating an agent and saving the workspace",
    "new-workspace",
    async (page) => {
      await free(page);
      const task = `Collect release notes for ${"project-".repeat(12)}alpha`;
      const topic = `Collect release notes for ${"product-".repeat(12)}alpha`;
      const name = "Collect release notes for…";
      const field = customAnswer(page, t("onboarding.chat.work.question"));
      await field.fill(task);
      await button(page, t("common.back")).click();
      await free(page);
      assert.equal(await field.inputValue(), task);
      await field.press("Enter");
      await nameField(page).fill("Alex");
      await nameField(page).press("Enter");
      await customAnswer(page, t("onboarding.chat.weekly.question")).fill(topic);
      await button(page, t("common.done")).click();
      await choosePhone(page);
      await uncheckedSuggestions(page);
      const pending = await page.evaluateHandle(() => {
        const agent = window.openbot.agent;
        const create = agent.createAgent;
        const save = window.openbot.saveSetup;
        const creating = Promise.withResolvers<void>();
        const saving = Promise.withResolvers<void>();
        agent.createAgent = async (...args) => {
          agent.createAgent = create;
          await creating.promise;
          return create(...args);
        };
        window.openbot.saveSetup = async (...args) => {
          window.openbot.saveSetup = save;
          await saving.promise;
          return save(...args);
        };
        return { create: creating.resolve, save: saving.resolve };
      });
      await open(page);
      await page.getByRole("progressbar", { name: t("onboarding.launch.agents") }).waitFor();
      assert.equal((await roster(page)).length, 0);
      await pending.evaluate((calls) => calls.create());
      await page.getByRole("progressbar", { name: t("common.saving") }).waitFor();
      assert.equal((await roster(page)).length, 1);
      assert.equal((await setup(page)).completed, false);
      await pending.evaluate((calls) => calls.save());
      await checkChat(page, task);
      await select(page, t("onboarding.chat.weekly.review", { name }));
      const instruction = page.getByRole("textbox", { name: t("routine.settings.instruction"), exact: true });
      assert.equal(await instruction.inputValue(), topic);
      await instruction.fill("A".repeat(140));
      const controls = page.locator(".agent-routines-body");
      assert.ok(await controls.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      await button(page, t("common.cancel")).click();
      await button(page, t("routine.settings.discardConfirm")).click();
      await instruction.waitFor({ state: "hidden" });
    },
    380,
  );

  await run("Choose Polish, sign in, and open the first chat in Polish", "first-launch", async (page) => {
    const pl = translateFor("pl");
    const language = appLanguageOption("pl").label;
    const selected = page.getByRole("radio", { name: language, checked: true });
    const count = await page.getByRole("radio").count();
    for (let index = 0; index < count && !(await selected.count()); index++) await page.keyboard.press("ArrowDown");
    await selected.waitFor();
    await button(page, pl("account.language.continue")).click();
    await page.getByRole("textbox", { name: pl("account.login.email") }).fill("alex@example.com");
    await button(page, pl("account.login.sendCode")).click();
    const field = page.getByRole("textbox", { name: pl("account.otp.label") });
    await field.waitFor();
    const challenge = await page.evaluate(() => window.openbot.auth.getState());
    assert.ok(challenge.status === "code_sent" && challenge.developmentCode);
    await field.fill(challenge.developmentCode.replaceAll("-", ""));
    await select(page, pl("onboarding.chat.plans.free"));
    await chooseGoals(page, [pl("onboarding.chat.goals.shop.label")], pl);
    const name = page.getByRole("textbox", { name: pl("onboarding.chat.name") });
    await name.fill("Ola");
    await name.press("Enter");
    await extras(page, weeklySkip(pl), pl("onboarding.chat.phone.no"), pl);
    await page.getByRole("group", { name: pl("onboarding.history.question"), exact: true }).waitFor();
    await button(page, pl("onboarding.action.open")).click();
    await choice(page, pl("onboarding.chat.goals.shop.first")).waitFor();
    await page.getByRole("radiogroup", { name: pl("onboarding.chat.nextNamed", { name: "Ola" }) }).waitFor();
    const [main] = await roster(page);
    assert.ok(main);
    assert.equal(main.setupGuide, true);
    assert.equal(main.title, "");
    const file = await page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), main.id);
    assert.ok(file.text.includes(language) && file.text.includes("Ola"));
    const history = await page.evaluate((id) => window.openbot.agent.readConversation(id), main.id);
    assert.ok(
      history.messages.some(
        (item) => item.author === "assistant" && item.text.includes(pl("onboarding.chat.goals.start")),
      ),
    );
  });

  await run(
    "Change the analytics choice with the keyboard and label, then go back",
    "new-workspace-mac",
    async (page) => {
      await analyticsBox(page, false).press("Space");
      await analyticsBox(page, true).waitFor();
      await analyticsBox(page, true).press("Space");
      await analyticsBox(page, false).waitFor();
      await page.getByText(t("onboarding.consent.analyticsTitle"), { exact: true }).click();
      await analyticsBox(page, true).waitFor();
      await free(page);
      await goal(page, t("onboarding.chat.goals.shop.label")).waitFor();
      assert.equal(await analyticsEnabled(page), true);
      await button(page, t("common.back")).click();
      await analyticsBox(page, true).uncheck();
      await button(page, t("onboarding.chat.skip")).click();
      await choice(page, t("onboarding.chat.resume")).waitFor();
      assert.equal(await analyticsEnabled(page), false);
    },
    380,
  );

  await run("Go back during an answer and keep the name for editing", "new-workspace", async (page) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const back = button(page, t("common.back"));
    const plan = choice(page, t("onboarding.chat.plans.free"));
    await plan.click();
    await back.press("Enter");
    await page.getByRole("radio", { name: "English", checked: true }).waitFor();
    await button(page, t("account.language.continue")).click();
    await plan.waitFor();
    assert.equal(await plan.isChecked(), false);
    await plan.click();
    await chooseGoals(page, [t("onboarding.chat.goals.shop.label")]);
    const name = nameField(page);
    await name.fill("Alex");
    await name.press("Enter");
    await page.getByRole("log").getByText("Alex", { exact: true }).waitFor();
    await back.click();
    assert.equal(await name.inputValue(), "Alex");
    await name.fill("Sam");
    await name.press("Enter");
    await weeklyQuestion(page).waitFor();
    const history = page.getByRole("log");
    await history.getByText("Sam", { exact: true }).waitFor();
    assert.equal(await history.getByText("Alex", { exact: true }).count(), 0);
  });

  await run("Show the analytics checkbox when analytics is already on", "first-run-with-agents", async (page) => {
    await analyticsBox(page, true).waitFor();
    await button(page, t("onboarding.consent.termsLink")).click();
    await button(page, t("onboarding.consent.privacyLink")).click();
    await analyticsBox(page, true).uncheck();
    await free(page);
    await goal(page, t("onboarding.chat.goals.shop.label")).waitFor();
    assert.equal(await analyticsEnabled(page), false);
    await button(page, t("common.back")).click();
    await analyticsBox(page, false).waitFor();
  });

  await run("Pin Email and send the first task with one click", "new-workspace-mac", async (page) => {
    await button(page, t("common.back")).click();
    await page.getByRole("radio", { name: "English", checked: true }).waitFor();
    await button(page, t("common.continue")).click();
    await free(page);
    await page.getByText(t("onboarding.chat.free"), { exact: true }).waitFor();
    await chooseGoals(page, [t("onboarding.chat.goals.customers.label")]);
    await nameField(page).fill("Alex");
    await button(page, t("common.back")).click();
    const email = goal(page, t("onboarding.chat.goals.customers.label"));
    assert.equal(await email.isChecked(), true);
    await button(page, t("common.back")).click();
    await free(page);
    assert.equal(await email.isChecked(), true);
    await button(page, t("common.continue")).click();
    assert.equal(await nameField(page).inputValue(), "Alex");
    await nameField(page).press("Enter");
    await extras(page);
    await uncheckedSuggestions(page);
    assert.equal((await roster(page)).length, 0);
    await open(page);
    const main = await checkChat(page, t("onboarding.chat.goals.customers.label"));
    assert.equal(main.model, OPENCODE_DEFAULT_FREE_MODEL);
    await button(page, t("app.rail.email")).waitFor();
    await firstQuestion(page, "Alex").waitFor();
    await openInbox(page).click();
    await composer(page).waitFor({ state: "hidden" });
    await button(page, t("app.rail.agents")).click();
    await page.screenshot({ path: resolve(out, "first-task.png") });
    await choice(page, t("onboarding.chat.goals.customers.first")).click();
    await waitForSent(page, main.id, t("onboarding.chat.goals.customers.starter"));
    await firstQuestion(page, "Alex").waitFor({ state: "hidden" });
    await notifyQuestion(page).waitFor();
    await page.screenshot({ path: resolve(out, "notify.png") });
    await select(page, t("onboarding.chat.notify.no"));
    await notifyQuestion(page).waitFor({ state: "hidden" });
    assert.equal(await savedChat(page), null);
    assert.equal(
      await page.evaluate(async () => (await window.openbot.notifications.getPreference()).desktopNotifications),
      false,
    );
    assert.equal((await messages(page, main.id)).filter((item) => item.author === "user").length, 2);
  });

  await run("Skip, resume with the same agent, and add a suggested agent last", "new-workspace", async (page) => {
    await subscription(page);
    await button(page, t("onboarding.chat.skip")).click();
    await choice(page, t("onboarding.chat.resume")).waitFor();
    await choice(page, t("onboarding.chat.tour")).waitFor();
    await choice(page, t("onboarding.chat.goals.customers.first")).waitFor();
    const [main] = await roster(page);
    assert.ok(main);
    assert.equal(main.provider, "claude");
    assert.equal(main.description, "");
    assert.equal((await page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), main.id)).text, "");
    await choice(page, t("onboarding.chat.resume")).click();
    await interview(page, t("onboarding.chat.goals.shop.label"));
    const cards = await uncheckedSuggestions(page);
    await cards.getByRole("checkbox", { name: /Iris/ }).check();
    await button(page, t("onboarding.action.open")).waitFor();
    await open(page);
    assert.equal((await checkChat(page, t("onboarding.chat.goals.shop.label"))).id, main.id);
    const agents = await roster(page);
    assert.equal(agents.length, 2);
    assert.equal(agents.find((agent) => agent.name === "Iris")?.provider, "claude");
    await openSpecialist(page, "Iris");
  });

  await run("Do not read a default provider after skipping the plan and resuming", "new-workspace", async (page) => {
    const calls = await observeHistory(page);
    await button(page, t("onboarding.chat.skip")).click();
    await choice(page, t("onboarding.chat.resume")).click();
    await interview(page, t("onboarding.chat.goals.shop.label"));
    await uncheckedSuggestions(page);
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.shop.label"));
    assert.deepEqual(await calls.jsonValue(), []);
    assert.equal((await roster(page)).length, 1);
  });

  await run("Skip the first question and type a message without sending it", "new-workspace", async (page) => {
    await free(page);
    await chooseGoals(page, [t("onboarding.chat.goals.shop.label")]);
    const name = "Alex [QA](https://example.com)";
    await nameField(page).fill(name);
    await nameField(page).press("Enter");
    await extras(page);
    await uncheckedSuggestions(page);
    await open(page);
    const question = firstQuestion(page, name);
    await question.waitFor();
    const title = t("onboarding.chat.nextNamed", { name });
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "QA" }).count(), 0);
    assert.equal(await customAnswer(page, title).count(), 0);
    await button(page, t("prompt.question.skip")).click();
    await question.waitFor({ state: "hidden" });
    await page.keyboard.type("How can I get started?");
    await composer(page).getByText("How can I get started?").waitFor();
    await composer(page).fill("");
    assert.equal(await question.count(), 0);
    const [main] = await roster(page);
    assert.ok(main);
    const history = await page.evaluate((id) => window.openbot.agent.readConversation(id), main.id);
    assert.ok(!history.messages.some((item) => item.author === "user" && item.itemType !== AGENT_WELCOME_ITEM_TYPE));
  });

  await run(
    "Keep edited instructions on resume and dismiss the example after a message",
    "new-workspace",
    async (page) => {
      const calls = await observeHistory(page);
      await free(page);
      await button(page, t("onboarding.chat.skip")).click();
      const resume = choice(page, t("onboarding.chat.resume"));
      await resume.waitFor();
      const [main] = await roster(page);
      assert.ok(main);
      assert.equal(main.provider, "opencode");
      const text = "Keep all drafts in my project folder.";
      await page.evaluate((input) => window.openbot.agent.saveAgentInstructions(input), {
        agentId: main.id,
        expected: "",
        text,
      });
      await resume.click();
      const work = goal(page, t("onboarding.chat.goals.shop.label"));
      await work.press("a");
      const answer = customAnswer(page, t("onboarding.chat.work.question"));
      assert.equal(await answer.inputValue(), "a");
      await answer.press("Backspace");
      await work.check();
      await button(page, t("common.continue")).click();
      await nameField(page).fill("");
      await nameField(page).press("Enter");
      await extras(page);
      await uncheckedSuggestions(page);
      assert.deepEqual(await calls.jsonValue(), []);
      await open(page);
      const example = choice(page, t("onboarding.chat.goals.shop.first"));
      await firstQuestion(page).waitFor();
      await example.waitFor();
      assert.equal((await page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), main.id)).text, text);
      const message = "Which sources can I use?";
      await composer(page).fill(message);
      await example.waitFor({ state: "hidden" });
      await composer(page).fill("");
      await example.waitFor();
      await composer(page).fill(message);
      await composer(page).press("Enter");
      await example.waitFor({ state: "hidden" });
      await page.waitForFunction(
        async ({ id, message }) => {
          const history = await window.openbot.agent.readConversation(id);
          return history.messages.some((item) => item.author === "user" && item.text === message);
        },
        { id: main.id, message },
      );
      assert.equal(await firstQuestion(page).count(), 0);
      assert.equal((await roster(page)).length, 1);
    },
  );

  await run(
    "Retry a failed save once with a free agent in a narrow window",
    "new-workspace",
    async (page) => {
      await free(page);
      await interview(page, t("onboarding.chat.goals.customers.label"));
      await (await uncheckedSuggestions(page)).getByRole("checkbox", { name: /Quill/ }).check();
      await failSave(page);
      const before = await roster(page);
      assert.deepEqual(before.map((agent) => agent.name).sort(), ["OpenBot", "Quill"]);
      await retry(page);
      await checkChat(page, t("onboarding.chat.goals.customers.label"));
      assert.deepEqual(
        (await roster(page)).map((agent) => agent.id),
        before.map((agent) => agent.id),
      );
      await openSpecialist(page, "Quill");
      await page.screenshot({ path: resolve(out, "quiet-agent-narrow.png") });
      await page.setViewportSize({ width: 380, height: 480 });
      const hello = page.getByRole("heading", { name: t("onboarding.chat.agent.hello", { name: "Quill" }) });
      await hello.scrollIntoViewIfNeeded();
      assert.ok(((await hello.boundingBox())?.y ?? -1) >= 0);
      await page.screenshot({ path: resolve(out, "quiet-agent-short.png") });
    },
    380,
  );

  await run("Change providers after a failed save and keep both agents", "new-workspace", async (page) => {
    await page.evaluate(() => {
      window.openbot.analyzeSetupHistory = async () => ({ requests: 0, matches: [] });
    });
    const addAtlas = async () => {
      await (await uncheckedSuggestions(page)).getByRole("checkbox", { name: /Atlas/ }).check();
    };
    await free(page);
    await interview(page, t("onboarding.chat.goals.social.label"));
    await addAtlas();
    await failSave(page);
    const before = await roster(page);
    assert.equal(before.length, 2);
    assert.ok(before.every((agent) => agent.provider === "opencode"));
    await backTo(page, choice(page, t("onboarding.chat.plans.free")));
    await subscription(page);
    await answerProfile(page, t("onboarding.chat.goals.social.label"));
    await extras(page);
    await addAtlas();
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.social.label"));
    const after = await roster(page);
    assert.deepEqual(
      after.map((agent) => agent.id),
      before.map((agent) => agent.id),
    );
    assert.ok(after.every((agent) => agent.provider === "claude"));
  });

  await run("Show the connect card for a typed plan and fall back to a free model", "new-workspace", async (page) => {
    const calls = await observeHistory(page);
    const planAnswer = customAnswer(page, t("onboarding.chat.plan"));
    const gemini = async () => {
      await planAnswer.fill("I pay for Gemini Pro");
      await button(page, t("common.done")).click();
      await page.getByText(t("onboarding.chat.connect", { provider: "Gemini" }), { exact: true }).waitFor();
    };
    await page.getByRole("radio", { name: t("onboarding.chat.plans.free") }).waitFor();
    await gemini();
    await page.getByRole("progressbar", { name: "Gemini" }).waitFor();
    assert.deepEqual(await calls.jsonValue(), []);
    await button(page, t("onboarding.provider.more")).click();
    await button(page, t("onboarding.action.connect"))
      .or(button(page, t("common.download")))
      .waitFor();
    await button(page, t("common.back")).click();
    await planAnswer.fill("A team plan from work");
    await button(page, t("common.done")).click();
    await page.getByText(t("onboarding.chat.connectUnknown"), { exact: true }).waitFor();
    await page.getByRole("radio", { name: /ChatGPT/ }).waitFor();
    assert.equal(await page.getByRole("radio", { checked: true }).count(), 0);
    assert.deepEqual(await calls.jsonValue(), []);
    await page.getByRole("radio", { name: /ChatGPT/ }).click();
    await page.getByText(t("onboarding.chat.connected", { provider: "ChatGPT" }), { exact: true }).waitFor();
    await button(page, t("common.back")).click();
    await gemini();
    await button(page, t("onboarding.choice.startFreeInstead")).click();
    await page.getByText(t("onboarding.chat.free"), { exact: true }).waitFor();
    await interview(page, t("onboarding.chat.goals.shop.label"));
    await uncheckedSuggestions(page);
    await open(page);
    assert.equal((await checkChat(page, t("onboarding.chat.goals.shop.label"))).provider, "opencode");
    assert.deepEqual(await calls.jsonValue(), ["codex"]);
  });

  await run("Hide, restore and move the OpenBot card without a Delete action", "new-workspace", async (page) => {
    await page.evaluate((key) => localStorage.setItem(key, "false"), LEFT_PANEL_COLLAPSED_STORAGE_KEY);
    await free(page);
    await interview(page, t("onboarding.chat.goals.shop.label"));
    await uncheckedSuggestions(page);
    await open(page);
    const main = await checkChat(page, t("onboarding.chat.goals.shop.label"));
    const pin = button(page, t("sidebar.pinned.agent", { name: main.name }));
    const row = page.locator(".sidebar .agent-row:not(.sidebar-pinned-row)").filter({
      has: page.getByText(main.name, { exact: true }),
    });
    const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
    const more = () => item(t("sidebar.agentMenu.more")).hover();
    const move = () => item(t("sidebar.moveTo")).hover();
    const hide = item(t("sidebar.agentMenu.hide"));
    const remove = item(t("sidebar.agentMenu.delete"));
    await pin.waitFor();
    assert.equal((await pin.innerText()).trim(), main.name);
    await pin.screenshot({ path: resolve(out, "openbot-card.png") });
    await pin.click({ button: "right" });
    await more();
    await hide.waitFor();
    assert.equal(await remove.count(), 0);
    await page.screenshot({ path: resolve(out, "openbot-menu.png") });
    await hide.click();
    await pin.waitFor({ state: "hidden" });
    await button(page, t("agent.hideUndo.action")).click();
    await pin.waitFor();
    await pin.click({ button: "right" });
    await move();
    await item(t("sidebar.new.section")).click();
    await page.getByRole("textbox", { name: t("sidebar.section.newNameLabel") }).fill("Personal");
    await page.keyboard.press("Enter");
    await row.waitFor();
    await pin.waitFor({ state: "hidden" });
    const layout = () => page.evaluate(() => window.openbot.agent.getSidebarLayout());
    const folder = (await layout()).sections.find((section) => section.name === "Personal");
    assert.ok(folder);
    assert.equal((await layout()).agentAssignments[main.id], folder.id);
    assert.ok(!(await pins(page)).items.some((entry) => entry.id === main.id));

    await row.click({ button: "right" });
    await move();
    await item(t("sidebar.section.unassigned")).click();
    await page.waitForFunction(
      async (id) => !(await window.openbot.agent.getSidebarLayout()).agentAssignments[id],
      main.id,
    );
    await row.click({ button: "right" });
    await item(t("sidebar.pin")).click();
    await pin.click({ button: "right" });
    await move();
    await item("Personal").click();
    await row.waitFor();
    await pin.waitFor({ state: "hidden" });
    assert.equal((await layout()).agentAssignments[main.id], folder.id);
    await row.click({ button: "right" });
    await more();
    await hide.click();
    await button(page, t("sidebar.hidden.label", { count: 1 })).click();
    await page.locator(".sidebar-hidden-group .agent-row").click({ button: "right" });
    const restore = item(t("sidebar.agentMenu.restoreTo", { section: "Personal" }));
    await restore.waitFor();
    await more();
    await item(t("sidebar.agentMenu.duplicate")).waitFor();
    assert.equal(await remove.count(), 0);
    await restore.click();
    await page.locator(".sidebar-hidden-group").waitFor({ state: "hidden" });

    await row.click({ button: "right" });
    await more();
    await item(t("sidebar.agentMenu.duplicate")).click();
    const copy = page.locator(".sidebar .agent-row").filter({ hasText: "OpenBot copy" });
    await copy.click({ button: "right" });
    await more();
    await remove.waitFor();
    await page.keyboard.press("Escape");
    await remove.waitFor({ state: "hidden" });
    assert.equal((await roster(page)).filter((agent) => agent.setupGuide).length, 1);
    await row.click({ button: "right" });
    await item(t("sidebar.agentMenu.edit")).click();
    await page.getByText(t("agentSettings.advanced.title"), { exact: true }).click();
    await page.getByText(t("agentSettings.deleteHistory.title"), { exact: true }).waitFor();
    assert.equal(await button(page, t("agentSettings.deleteAgent.title")).count(), 0);
    await page.screenshot({ path: resolve(out, "openbot-settings.png") });
  });

  await run("Preserve other agents, a namesake, pins, and a custom answer", "first-run-with-agents", async (page) => {
    const before = await roster(page);
    const first = before.find((agent) => agent.name === "OpenBot");
    assert.ok(first);
    await page.evaluate(
      async ({ id, rail, sidebar }) => {
        localStorage.setItem(rail, JSON.stringify({ library: true }));
        localStorage.setItem(sidebar, "false");
        await window.openbot.agent.setSidebarPins({ items: [{ kind: "agent", id }] });
      },
      { id: first.id, rail: RAIL_PINS_STORAGE_KEY, sidebar: LEFT_PANEL_COLLAPSED_STORAGE_KEY },
    );
    await free(page);
    const task = "Sort my holiday photos";
    await customAnswer(page, t("onboarding.chat.work.question")).fill(task);
    await button(page, t("common.continue")).click();
    await nameField(page).fill("Alex");
    await button(page, t("common.continue")).click();
    await extras(page);
    await uncheckedSuggestions(page);
    await open(page);
    const main = await checkChat(page, task);
    await select(page, task);
    await waitForSent(page, main.id, t("onboarding.chat.own.starter", { task }));
    const after = await roster(page);
    assert.notEqual(main.id, first.id);
    assert.deepEqual(
      after.filter((agent) => agent.id !== main.id),
      before,
    );
    assert.deepEqual(
      (await pins(page)).items.map((pin) => pin.id),
      [first.id, main.id],
    );
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), RAIL_PINS_STORAGE_KEY),
      JSON.stringify({ library: true }),
    );
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), LEFT_PANEL_COLLAPSED_STORAGE_KEY), "false");
  });

  await run("Pin Email for a typed answer and offer the inbox", "new-workspace", async (page) => {
    await free(page);
    const task = "I need to sort my inbox";
    await customAnswer(page, t("onboarding.chat.work.question")).fill(task);
    await button(page, t("common.continue")).click();
    await nameField(page).fill("Alex");
    await nameField(page).press("Enter");
    await extras(page, t("onboarding.chat.email.unread"));
    await uncheckedSuggestions(page);
    await open(page);
    await checkChat(page, task);
    for (const name of ["schedule", "email", "crm"] as const) await button(page, t(`app.rail.${name}`)).waitFor();
    assert.equal(await button(page, t("app.rail.library")).count(), 0);
    await openInbox(page).waitFor();
    await choice(page, task).waitFor();
    assert.equal((await roster(page)).length, 1);
  });

  await run(
    "Show the iPhone app in setup and keep the install option in chat when sign-in is deferred",
    "new-workspace",
    async (page) => {
      await free(page);
      await answerProfile(page, t("onboarding.chat.goals.customers.label"));
      const platform = t("sidebar.mobileApp.iphone");
      const calls = await phoneActions(page);
      await extras(page, weeklySkip(), platform);
      await checkPhoneInstall(page, platform, IOS_APP_STORE_URL, calls);
      const release = await page.evaluateHandle(() => {
        const auth = window.openbot.auth;
        const create = auth.createMobileConnect;
        const pending = Promise.withResolvers<void>();
        auth.createMobileConnect = async () => {
          auth.createMobileConnect = create;
          const ticket = await create();
          await pending.promise;
          return ticket;
        };
        return pending.resolve;
      });
      const signIn = button(page, t("settings.mobileConnect.add.continue"));
      const qr = page.getByRole("img", { name: t("settings.mobileConnect.iosApp.qrLabel") });
      const installBox = await qr.boundingBox();
      const later = button(page, t("onboarding.chat.phone.no"));
      const laterBox = await later.boundingBox();
      await signIn.click();
      await page.waitForFunction((actions) => actions.created === 1, calls);
      await button(page, t("common.back")).click();
      assert.equal(await signIn.isDisabled(), true);
      await release.evaluate((resolve) => resolve());
      await page.waitForFunction((actions) => actions.cancelled === 1, calls);
      await signIn.click();
      await signInCode(page).locator("img").waitFor();
      await page.getByRole("timer").waitFor();
      assert.deepEqual(await signInCode(page).boundingBox(), installBox);
      assert.deepEqual(await later.boundingBox(), laterBox);
      await button(page, t("common.back")).click();
      await qr.waitFor();
      assert.equal(await page.getByRole("timer").count(), 0);
      await page.waitForFunction((actions) => actions.cancelled === 2, calls);
      await button(page, t("onboarding.chat.phone.no")).click();
      await uncheckedSuggestions(page);
      await open(page);
      await checkChat(page, t("onboarding.chat.goals.customers.label"));
      assert.equal(await qr.count(), 0);
      await button(page, t("app.rail.email")).click();
      await composer(page).waitFor({ state: "hidden" });
      await button(page, t("app.rail.agents")).click();
      const install = choice(page, t("onboarding.chat.phone.install", { platform }));
      await install.click();
      await qr.waitFor();
      await button(page, t("common.close")).click();
      await button(page, t("app.rail.agents")).click();
      const question = firstQuestion(page, "Alex");
      await question.waitFor();
      assert.equal(await install.isChecked(), false);
      await button(page, t("prompt.question.cancel")).click();
      await question.waitFor({ state: "hidden" });
      await page.keyboard.type("My own question");
      await composer(page).getByText("My own question").waitFor();
      await composer(page).fill("");
      assert.equal(await question.count(), 0);
    },
  );

  for (const withPlan of [false, true]) {
    await run(
      withPlan
        ? "Pick agents last and skip the connected phone on Back"
        : "Change phones, renew a code and connect Android during setup",
      "new-workspace",
      async (page) => {
        if (withPlan) await subscription(page);
        else await free(page);
        await answerProfile(page, t("onboarding.chat.goals.social.label"));
        const agent = withPlan ? /Pixel/ : /Atlas/;
        const calls = await phoneActions(page);
        const iphone = t("sidebar.mobileApp.iphone");
        await extras(page, weeklySkip(), iphone);
        await checkPhoneInstall(page, iphone, IOS_APP_STORE_URL, calls);
        await button(page, t("common.back")).click();
        const platform = t("sidebar.mobileApp.android");
        await select(page, platform);
        await checkPhoneInstall(page, platform, ANDROID_PLAY_STORE_URL, calls);
        const progress = page.getByRole("progressbar");
        const steps = await progress.getAttribute("aria-valuemax");
        const deviceName = "Test Android";
        await page.evaluate((name) => {
          const auth = window.openbot.auth;
          const create = auth.createMobileConnect;
          const list = auth.listMobileConnectedDevices;
          let attempt = 0;
          auth.createMobileConnect = async () => {
            attempt += 1;
            if (attempt === 1) throw new Error("Cannot connect.");
            const ticket = await create();
            return attempt === 2 ? { ...ticket, expiresAt: Date.now() - 1 } : ticket;
          };
          auth.listMobileConnectedDevices = async (id) => {
            const devices = await list(id);
            if (attempt === 3) {
              devices.push({
                sessionId: "test-android",
                name,
                platform: "android",
                connectedAt: Date.now(),
                lastActiveAt: Date.now(),
                via: "code",
              });
            }
            return devices;
          };
        }, deviceName);
        await button(page, t("settings.mobileConnect.add.continue")).click();
        await page.getByRole("alert").waitFor();
        const renew = button(page, t("settings.mobileConnect.code.new"));
        await renew.click();
        await page.getByText(t("settings.mobileConnect.code.expired"), { exact: true }).waitFor();
        await renew.click();
        await page.getByText(t("settings.mobileConnect.qr.connected", { name: deviceName })).waitFor();
        assert.equal(await signInCode(page).count(), 0);
        assert.equal(await progress.getAttribute("aria-valuemax"), steps);
        const cards = await uncheckedSuggestions(page);
        await cards.getByRole("checkbox", { name: agent }).check();
        await button(page, t("common.back")).click();
        await select(page, weeklySkip());
        await page.getByText(t("settings.mobileConnect.qr.connected", { name: deviceName })).waitFor();
        const chosen = suggestedAgents(page).getByRole("checkbox", { name: agent, checked: true });
        await chosen.waitFor();
        await open(page);
        await checkChat(page, t("onboarding.chat.goals.social.label"));
        await firstQuestion(page, "Alex").waitFor();
        await chatWith(page, withPlan ? "Pixel" : "Atlas").waitFor();
        assert.equal(await choice(page, t("onboarding.chat.phone.install", { platform })).count(), 0);
        assert.equal((await calls.jsonValue()).cancelled, 0);
      },
      380,
    );
  }

  await run("Open CRM and write before the agent replies", "new-workspace-with-slow-greeting", async (page) => {
    await free(page);
    await interview(page, t("onboarding.chat.goals.social.label"));
    await uncheckedSuggestions(page);
    await open(page);
    await firstQuestion(page, "Alex").waitFor();
    assert.equal(await page.getByText(t("onboarding.chat.goals.start"), { exact: false }).count(), 0);
    await button(page, t("app.rail.crm")).click();
    await composer(page).waitFor({ state: "hidden" });
    await button(page, t("app.rail.agents")).click();
    assert.ok(await composer(page).isEditable());
    await composer(page).fill("Compare the two proposals.");
    await checkChat(page, t("onboarding.chat.goals.social.label"));
  });

  await run("Reject paid models and retry with another free model", "new-workspace", async (page) => {
    await free(page);
    await interview(page, t("onboarding.chat.goals.shop.label"));
    await uncheckedSuggestions(page);
    await page.evaluate(() => {
      const agent = window.openbot.agent;
      const list = agent.listModels;
      let first = true;
      agent.listModels = async () => {
        const base = (await list()).find((model) => model.provider === "opencode");
        if (!base) throw new Error("Missing OpenCode fixture.");
        const paid = { ...base, id: "opencode-go/other", name: "Other" };
        if (first) {
          first = false;
          return [paid];
        }
        return [paid, { ...base, id: "opencode/big-pickle", name: "Big Pickle" }];
      };
    });
    await open(page);
    await page.getByRole("alert").waitFor();
    assert.equal((await setup(page)).completed, false);
    assert.deepEqual(await roster(page), []);
    await retry(page);
    assert.equal((await checkChat(page, t("onboarding.chat.goals.shop.label"))).model, "opencode/big-pickle");
  });

  await run("Wait for the free models when they arrive late", "new-workspace", async (page) => {
    await page.evaluate(() => {
      const agent = window.openbot.agent;
      const list = agent.listModels;
      let empty = 3;
      agent.listModels = async (serverId) => {
        const models = await list(serverId);
        if (empty === 0) return models;
        empty -= 1;
        return models.filter((model) => model.provider !== "opencode");
      };
    });
    await free(page);
    await button(page, t("onboarding.chat.skip")).click();
    await composer(page).waitFor();
    assert.equal((await setup(page)).completed, true);
    const agents = await roster(page);
    assert.deepEqual(
      agents.map((agent) => agent.name),
      ["OpenBot"],
    );
  });

  await run("Open an existing server without creating agents", "onboarding", async (page) => {
    const calls = await observeHistory(page);
    const before = await roster(page);
    await page.getByRole("button", { name: /Open OpenBot team/ }).click();
    await page.waitForFunction(async () => (await window.openbot.getSetupState()).completed);
    const server = await page.evaluate(async () => (await window.openbot.servers.list()).find((entry) => entry.active));
    assert.equal(server?.kind, "remote");
    assert.deepEqual(await calls.jsonValue(), []);
    assert.deepEqual(await roster(page), before);
  });
  await run("Stay in setup when an existing server does not answer", "onboarding", async (page) => {
    const name = "Research server";
    await page.evaluate(() => {
      window.openbot.servers.retryConnection = async () => {
        throw new Error("The host is offline.");
      };
    });
    await page.getByRole("button", { name: t("onboarding.existing.open", { name }) }).click();
    await page.getByText(t("onboarding.existing.openFailed", { name })).waitFor();
    assert.equal((await setup(page)).completed, false);
    const active = await page.evaluate(async () => (await window.openbot.servers.list()).find((entry) => entry.active));
    assert.equal(active?.kind, "local");
    await page.getByRole("button", { name: t("onboarding.existing.startNew") }).click();
    await choice(page, t("onboarding.chat.plans.free")).waitFor();
    assert.equal(await page.getByText(t("onboarding.existing.openFailed", { name })).count(), 0);
  });
  await run("Continue after a reload without the server list, and go back to it", "onboarding", async (page) => {
    const servers = page.getByRole("heading", { name: t("onboarding.existing.title") });
    const startNew = page.getByRole("button", { name: t("onboarding.existing.startNew") });
    const work = page.getByRole("group", { name: t("onboarding.chat.work.question"), exact: true });
    const back = button(page, t("common.back"));
    await startNew.click();
    await choice(page, t("onboarding.chat.plans.free")).waitFor();
    await back.click();
    await servers.waitFor();
    await startNew.click();
    await free(page);
    await chooseGoals(page, [t("onboarding.chat.goals.shop.label")]);
    await nameField(page).fill("Alex");
    await page.reload({ waitUntil: "domcontentloaded" });
    await nameField(page).waitFor();
    assert.equal(await servers.count(), 0);
    await back.click();
    await work.waitFor();
    await back.click();
    await choice(page, t("onboarding.chat.plans.free")).waitFor();
    await back.click();
    await servers.waitFor();
    await startNew.click();
    await free(page);
    await work.waitFor();
    assert.equal(await page.getByRole("checkbox", { name: t("onboarding.chat.goals.shop.label") }).isChecked(), true);
  });
  await run("Start on this computer when a joined server was selected", "first-run-on-joined-server", async (page) => {
    const calls = await observeHistory(page);
    await page.getByRole("button", { name: t("onboarding.existing.startNew") }).click();
    await free(page);
    const server = await page.evaluate(async () => (await window.openbot.servers.list()).find((entry) => entry.active));
    assert.equal(server?.kind, "local");
    await interview(page, t("onboarding.chat.goals.shop.label"));
    await uncheckedSuggestions(page);
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.shop.label"));
    assert.deepEqual(await calls.jsonValue(), []);
    assert.equal((await roster(page)).length, 1);
  });
  await run("Keep the answers and later pins after a skip in the middle of setup", "new-workspace", async (page) => {
    await free(page);
    await answerProfile(page, t("onboarding.chat.goals.social.label"));
    const later = choice(page, weeklySkip());
    await later.waitFor();
    await button(page, t("onboarding.chat.skip")).click();
    const resume = choice(page, t("onboarding.chat.resume"));
    await resume.waitFor();
    await firstQuestion(page, "Alex").waitFor();
    await choice(page, t("onboarding.chat.goals.social.first")).waitFor();
    assert.equal(await choice(page, t("onboarding.chat.goals.customers.first")).count(), 0);
    const libraryPin = page.getByRole("menuitemcheckbox", {
      name: t("app.rail.pinPage", { name: t("app.rail.library") }),
    });
    await button(page, t("app.rail.more")).click();
    await libraryPin.click();
    await page.keyboard.press("Escape");
    await libraryPin.waitFor({ state: "hidden" });
    await resume.click();
    await later.waitFor();
    assert.equal(await nameField(page).count(), 0);
    await button(page, t("common.back")).click();
    assert.equal(await nameField(page).inputValue(), "Alex");
    await nameField(page).press("Enter");
    await extras(page);
    await uncheckedSuggestions(page);
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.social.label"));
    const rail = await page.evaluate((key) => localStorage.getItem(key), RAIL_PINS_STORAGE_KEY);
    const choices = JSON.parse(rail ?? "{}");
    assert.equal(choices.library, true);
    assert.equal(choices.crm, true);
    assert.equal((await roster(page)).length, 1);
  });

  await run(
    "Offer the unfinished setup again after a message, then show the first tasks",
    "new-workspace",
    async (page) => {
      await free(page);
      await answerProfile(page, t("onboarding.chat.goals.shop.label"));
      const later = choice(page, weeklySkip());
      await later.waitFor();
      await button(page, t("onboarding.chat.skip")).click();
      await firstQuestion(page, "Alex").waitFor();
      await composer(page).fill("Hello");
      await composer(page).press("Enter");
      const unfinished = page.getByRole("radiogroup", { name: t("onboarding.chat.unfinished"), exact: true });
      await unfinished.waitFor();
      assert.equal(await unfinished.getByRole("radio").count(), 1);
      await choice(page, t("onboarding.chat.resume")).click();
      await extras(page);
      await uncheckedSuggestions(page);
      await open(page);
      await firstQuestion(page, "Alex").waitFor();
      assert.equal(await unfinished.count(), 0);
      assert.equal((await roster(page)).length, 1);
    },
  );

  await run("Continue at the same question after a reload", "new-workspace", async (page) => {
    await free(page);
    await answerProfile(page, t("onboarding.chat.goals.customers.label"));
    const later = choice(page, weeklySkip());
    await later.waitFor();
    await page.reload({ waitUntil: "domcontentloaded" });
    await later.waitFor();
    assert.equal(await nameField(page).count(), 0);
    assert.equal(await choice(page, t("onboarding.chat.plans.free")).count(), 0);
    await extras(page);
    await uncheckedSuggestions(page);
    await open(page);
    const main = await checkChat(page, t("onboarding.chat.goals.customers.label"));
    const saved = await page.evaluate(() => ({
      draft: localStorage.getItem("openbot:setup-draft"),
      chat: localStorage.getItem("openbot:first-chat"),
    }));
    assert.equal(saved.draft, null);
    assert.equal(JSON.parse(saved.chat ?? "{}").agentId, main.id);
  });

  await run("Show the first question only after the greeting", "new-workspace", async (page) => {
    await free(page);
    await interview(page, t("onboarding.chat.goals.shop.label"));
    await uncheckedSuggestions(page);
    const shown = await page.evaluateHandle(
      (name) => {
        const states = new Set<string>();
        const read = async () => {
          if (!document.body.innerText.includes(name)) return;
          const main = (await window.openbot.agent.listAgents()).find((agent) => agent.setupGuide);
          const history = main && (await window.openbot.agent.readConversation(main.id));
          states.add(history?.messages.some((message) => message.author === "assistant") ? "greeted" : "early");
        };
        new MutationObserver(() => void read()).observe(document.body, { childList: true, subtree: true });
        return states;
      },
      t("onboarding.chat.nextNamed", { name: "Alex" }),
    );
    await open(page);
    await firstQuestion(page, "Alex").waitFor();
    await checkChat(page, t("onboarding.chat.goals.shop.label"));
    assert.deepEqual(await shown.evaluate((states) => [...states]), ["greeted"]);
  });

  await run("Show the first prompt again after a restart and ignore damaged saved data", "playground", async (page) => {
    const save = (value: string) => page.evaluate((saved) => localStorage.setItem("openbot:first-chat", saved), value);
    const answers = { name: "Alex", task: "", goals: ["shop"], specialists: [], pages: [] };
    const target = { serverId: LOCAL_SERVER_ID, agentId: "sales", threadId: "thread-sales", action: "start" };
    const openSales = async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      await page
        .getByRole("button", { name: /Sales Outbound/ })
        .first()
        .click();
      await page
        .getByRole("textbox", { name: t("composer.placeholder.message", { name: "Sales Outbound" }) })
        .waitFor();
    };
    await save(JSON.stringify({ ...target, accountId: "user-1", answers, specialistIds: [] }));
    await openSales();
    await firstQuestion(page, "Alex").waitFor();
    await save(JSON.stringify({ ...target, accountId: "user-2", answers, specialistIds: [] }));
    await openSales();
    assert.equal(await firstQuestion(page, "Alex").count(), 0);
    await save('{"action":"start","answers":');
    await openSales();
    assert.equal(await firstQuestion(page, "Alex").count(), 0);
  });

  await run(
    "Return to the chosen plan with an error when the free download fails after a skip",
    "setup-firstrunflow--free-download-fails",
    async (page) => {
      await select(page, "Claude");
      await page.locator(".setup-connect-card, .setup-provider").first().waitFor();
      await button(page, t("onboarding.chat.skip")).click();
      const wait = page.getByRole("progressbar", { name: t("onboarding.launch.downloading") });
      await wait.waitFor();
      const alert = page.getByRole("alert");
      await alert.waitFor();
      assert.ok((await alert.innerText()).trim());
      await page.locator(".setup-provider").first().waitFor();
      assert.ok(await page.locator(".setup-provider").getByText("Claude").count());
      await button(page, t("onboarding.chat.skip")).click();
      await wait.waitFor();
      assert.equal(await alert.count(), 0);
    },
  );

  await run(
    "Cancel the free download wait and open the workspace later",
    "setup-firstrunflow--free-still-downloading",
    async (page) => {
      await free(page);
      await answerProfile(page, t("onboarding.chat.goals.shop.label"));
      const wait = page.getByRole("progressbar", { name: t("onboarding.launch.downloading") });
      const cancel = button(page, t("common.cancel"));
      await button(page, t("onboarding.chat.skip")).click();
      await wait.waitFor();
      await cancel.click();
      await wait.waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("alert").count(), 0);
      await weeklyQuestion(page).waitFor();
      await button(page, t("onboarding.chat.skip")).click();
      await wait.waitFor();
      await cancel.waitFor();
    },
  );

  await run(
    "Ask about notifications after the first task, then show the weekly task",
    "new-workspace",
    async (page) => {
      await free(page);
      await answerProfile(page, t("onboarding.chat.goals.shop.label"));
      const topic = t("onboarding.chat.shop.orders");
      await extras(page, topic);
      await uncheckedSuggestions(page);
      await open(page);
      const main = await checkChat(page, t("onboarding.chat.goals.shop.label"));
      await firstQuestion(page, "Alex").waitFor();
      await select(page, t("onboarding.chat.goals.shop.first"));
      await waitForSent(page, main.id, t("onboarding.chat.goals.shop.starter"));
      await notifyQuestion(page).waitFor();
      await select(page, t("onboarding.chat.notify.yes"));
      const pending = page.getByRole("radiogroup", { name: t("onboarding.chat.weekly.pending"), exact: true });
      await pending.waitFor();
      assert.equal(await pending.getByRole("radio").count(), 1);
      await button(page, t("prompt.question.skip")).click();
      await pending.waitFor({ state: "hidden" });
      assert.equal(await savedChat(page), null);
      assert.equal(
        await page.evaluate(async () => (await window.openbot.notifications.getPreference()).desktopNotifications),
        true,
      );
      assert.equal((await roster(page)).filter((agent) => agent.id === main.id).length, 1);
    },
  );

  await run("Plan everyday tasks and try the weekly task once", "new-workspace", async (page) => {
    const task = "Plan my week";
    await free(page);
    await customAnswer(page, t("onboarding.chat.work.question")).fill(task);
    await answerProfile(page);
    const topic = t("onboarding.chat.daily.meals");
    await extras(page, topic);
    const ideas = await uncheckedSuggestions(page);
    for (const name of [/Milo/, /Atlas/, /Quill/]) await ideas.getByRole("checkbox", { name }).waitFor();
    await ideas.getByRole("checkbox", { name: /Planning · Milo/ }).check();
    await open(page);
    const main = await checkChat(page, task);
    await chatWith(page, "Milo").waitFor();
    await weeklyReview(page, topic).waitFor();
    await choice(page, t("onboarding.chat.weekly.once")).click();
    await waitForSent(page, main.id, t("onboarding.chat.daily.instruction", { topic }));
  });

  await run(
    "Choose several tasks, add one, and see each of them in the first chat",
    "new-workspace",
    async (page) => {
      const labels = [
        t("onboarding.chat.goals.shop.label"),
        t("onboarding.chat.goals.customers.label"),
        t("onboarding.chat.goals.report.label"),
      ];
      const typed = "Learn Spanish for my trip";
      const back = button(page, t("common.back"));
      const field = customAnswer(page, t("onboarding.chat.work.question"));
      await free(page);
      await goal(page, t("onboarding.chat.goals.shop.label")).waitFor();
      await page.screenshot({ path: resolve(out, "goals.png") });
      await field.fill(typed);
      await chooseGoals(page, labels);
      await page
        .getByRole("log")
        .getByText([...labels, typed].join(" · "), { exact: true })
        .waitFor();
      await nameField(page).fill("Alex");
      await back.click();
      for (const label of labels) assert.ok(await goal(page, label).isChecked());
      assert.equal(await page.getByRole("checkbox", { checked: true }).count(), labels.length);
      assert.equal(await field.inputValue(), typed);
      await field.fill("");
      await button(page, t("common.continue")).click();
      await nameField(page).press("Enter");
      const topics = weeklyQuestion(page);
      const topic = t("onboarding.chat.sales.compare");
      for (const name of [t("onboarding.chat.shop.stock"), t("onboarding.chat.email.replies"), topic])
        await topics.getByRole("radio", { name }).waitFor();
      await extras(page, topic);
      await uncheckedSuggestions(page);
      await open(page);
      const main = await checkChat(page, labels.join("; "));
      assert.equal(main.description, labels.join(" · "));
      await weeklyReview(page, topic).waitFor();
      for (const name of [
        t("onboarding.chat.goals.shop.first"),
        t("onboarding.chat.goals.customers.first"),
        t("onboarding.chat.goals.report.first"),
      ])
        await choice(page, name).waitFor();
      await page.screenshot({ path: resolve(out, "goals-first-chat.png") });
      await select(page, t("onboarding.chat.goals.report.first"));
      await waitForSent(page, main.id, t("onboarding.chat.goals.report.starter"));
    },
    380,
  );

  await run("Start with the user's own task and offer usual weekly tasks", "new-workspace", async (page) => {
    const typed = "Find a birthday card for my sister";
    const topic = t("onboarding.chat.sales.compare");
    await free(page);
    await customAnswer(page, t("onboarding.chat.work.question")).fill(typed);
    await answerProfile(page);
    assert.equal(await weeklyQuestion(page).getByRole("radio").count(), 4);
    assert.equal(await weeklyQuestion(page).getByRole("radio", { name: typed }).count(), 0);
    await extras(page, topic);
    await uncheckedSuggestions(page);
    await open(page);
    const main = await checkChat(page, typed);
    await weeklyReview(page, topic).click();
    const instruction = page.getByRole("textbox", { name: t("routine.settings.instruction"), exact: true });
    await instruction.waitFor();
    assert.equal(await instruction.inputValue(), t("onboarding.chat.sales.instruction", { topic }));
    await button(page, t("common.cancel")).click();
    await instruction.waitFor({ state: "hidden" });
    await select(page, typed);
    await waitForSent(page, main.id, t("onboarding.chat.own.starter", { task: typed }));
  });

  await run("Offer the inbox before a weekly email task", "new-workspace", async (page) => {
    await free(page);
    await answerProfile(page, t("onboarding.chat.goals.customers.label"));
    const topic = t("onboarding.chat.email.replies");
    await extras(page, topic);
    await uncheckedSuggestions(page);
    await open(page);
    await checkChat(page, t("onboarding.chat.goals.customers.label"));
    const inbox = openInbox(page);
    await inbox.waitFor();
    const review = choice(page, t("onboarding.chat.weekly.review", { name: topic }));
    await review.waitFor();
    const [first, second] = [await inbox.boundingBox(), await review.boundingBox()];
    assert.ok(first && second && first.y < second.y);
    assert.equal(await choice(page, t("onboarding.chat.weekly.once")).count(), 0);
    await page.screenshot({ path: resolve(out, "email-first-chat.png") });
    await inbox.click();
    await composer(page).waitFor({ state: "hidden" });
  });

  await run("Save changed answers after an interrupted save", "new-workspace", async (page) => {
    await free(page);
    await interview(page, t("onboarding.chat.goals.shop.label"));
    await uncheckedSuggestions(page);
    await failSave(page);
    const [main] = await roster(page);
    assert.ok(main);
    const read = () => page.evaluate((id) => window.openbot.agent.readAgentInstructions(id), main.id);
    const before = t("onboarding.chat.goals.shop.label");
    assert.ok((await read()).text.includes(before));
    await backTo(page, goal(page, before));
    await goal(page, before).uncheck();
    await chooseGoals(page, [t("onboarding.chat.goals.customers.label")]);
    await nameField(page).press("Enter");
    await extras(page);
    await uncheckedSuggestions(page);
    await open(page);
    assert.equal((await checkChat(page, t("onboarding.chat.goals.customers.label"))).id, main.id);
    assert.ok(!(await read()).text.includes(before));
  });
  assert.ok(scenario > 0, "No scenario matches --only.");
  report.passed = report.failures.length === 0;
  if (!report.passed) process.exitCode = 1;
} finally {
  await browser.close();
  writeFileSync(resolve(out, `report${suffix}.json`), `${JSON.stringify(report, null, 2)}\n`);
}
