import { mkdir, writeFile } from "node:fs/promises";
import { type WebContents, webContents } from "electron";
import type { BrowserHost } from "../src/backend/browser-host";
import { runCauseEffect } from "../src/backend/effect-boundary";
import type { DynamicToolCallParams } from "../src/backend/protocol";
import { waitForPresentedFrame } from "./browser-smoke-frames";

const PASSWORD = "fixture-hidden-code-password-6120";
const CODE = "604213";
const OVER_BOXES = "position:absolute;inset:0;width:100%;height:100%";
const HIDDEN_STATE = "hidden:submit_secret only";

interface FixtureTarget {
  kind: string;
  ref?: string;
  revision?: number;
  selector?: string;
}

interface FixtureArguments {
  target?: FixtureTarget;
  targets?: FixtureTarget[];
  submitTarget?: FixtureTarget;
  method?: string;
  submission?: string;
  text?: string;
  mode?: string;
}

const codeInput = (attributes: string) =>
  `<input id="code" name="totp" aria-label="Authenticator code" maxlength="6" ${attributes}>`;
const LAYOUTS: Record<string, string> = {
  transparent: codeInput(`style="${OVER_BOXES};opacity:0"`),
  "aria-hidden": codeInput(`aria-hidden="true" style="${OVER_BOXES};color:transparent"`),
  "transparent-wrapper": `<div style="${OVER_BOXES};opacity:0">${codeInput("")}</div>`,
  "labeled-form": `<form style="${OVER_BOXES};opacity:0"><input type="hidden" name="csrf" value="1"><label>Authenticator code<input id="code" maxlength="6"></label></form>`,
  "aria-hidden-label": `<input id="code" aria-hidden="true" style="${OVER_BOXES};color:transparent"><label for="code" style="position:absolute;top:60px">Authenticator code</label>`,
};
const NOT_LISTED: Record<string, string> = {
  notRendered: '<input aria-label="Field" style="display:none">',
  invisible: '<input aria-label="Field" style="visibility:hidden">',
  disabled: '<input aria-label="Field" style="opacity:0" disabled>',
  readOnly: '<input aria-label="Field" style="opacity:0" readonly>',
  combobox: '<input aria-label="Field" role="combobox" style="opacity:0">',
  checkbox: '<input aria-label="Field" type="checkbox" style="opacity:0">',
  closedPanel: '<div style="opacity:0"><input aria-label="Field"><button>Search</button></div>',
  coveredPage: '<main aria-hidden="true"><h1>Page</h1><input aria-label="Field"></main>',
  behindDialog: '<input aria-label="Field" style="opacity:0"><dialog><button>Close</button></dialog>',
};

export function hiddenCodeFieldPage(layout: string): string {
  return `<!doctype html><meta charset="utf-8"><title>Sign in</title>
    <form id="login" onsubmit="return false"><label>Password<input id="password" type="password"></label><button id="next" type="button">Next</button></form>
    <main id="step" hidden><p>Enter the code from your authenticator app</p>
      <div style="position:relative;width:300px;height:48px"><div role="button" tabindex="0" aria-label="Code boxes" style="height:48px;border:1px solid">000000</div>${LAYOUTS[layout] ?? ""}</div>
      <button id="verify" type="button">Verify</button></main>
    <script>
      document.querySelector('#next').onclick = () => { document.querySelector('#login').style.display = 'none'; document.querySelector('#step').hidden = false; };
      document.querySelector('#verify').onclick = () => { sessionStorage.setItem('code', document.querySelector('#code').value); location.href = '/hidden-code-done'; };
    </script>`;
}

export async function runHiddenCodeFieldScenario(browser: BrowserHost, origin: string): Promise<void> {
  const signIn = (layout: string) => runLayout(browser, `${origin}/hidden-code-field?${layout}`);
  const layouts = await Promise.all(
    Object.keys(LAYOUTS).map(async (layout) => [layout, await signIn(layout)] as const),
  );
  const report = { layouts: Object.fromEntries(layouts), pages: await runOtherPages(browser, origin) };
  await mkdir(".openbot-build", { recursive: true });
  await writeFile(".openbot-build/browser-hidden-code-field.json", JSON.stringify(report, null, 2));
  if ([...Object.values(report.layouts), report.pages].some((checks) => Object.values(checks).includes(false)))
    throw new Error(`A hidden code field was not handled: ${JSON.stringify(report)}`);
}

async function runLayout(browser: BrowserHost, url: string): Promise<Record<string, boolean>> {
  return withPage(browser, url, async (page) => {
    await page.fillPassword();
    const { field, verify, snapshot } = await page.read();
    const click = await page.call("click", { target: field });
    const type = await page.call("type", { target: field, text: "1", mode: "replace" });
    const css = await page.call("click", { target: { kind: "css", selector: "#code" } });
    const fieldAsButtonRefused = await page.prepare("authenticator", field, field).then(
      (handoff) => {
        handoff.cancel();
        return false;
      },
      () => true,
    );
    const handoff = await page.prepare("authenticator", field, verify);
    const outcome = await runCauseEffect(handoff.submit(CODE, true));
    return {
      markedHidden: snapshot.includes(HIDDEN_STATE),
      clickRefused: !click.success && click.text.includes("submit_secret"),
      typeRefused: !type.success && type.text.includes("submit_secret"),
      cssStillRefused: !css.success,
      fieldAsButtonRefused,
      vaultFillable: handoff.vaultFillable,
      submitted: outcome === "submitted",
      codeReachedPage: (await page.contents.executeJavaScript("sessionStorage.getItem('code')", true)) === CODE,
      passwordNotShown: !snapshot.includes(PASSWORD),
    };
  });
}

async function runOtherPages(browser: BrowserHost, origin: string): Promise<Record<string, boolean>> {
  return withPage(browser, `${origin}/hidden-code-field?transparent`, async (page) => {
    const hiddenCode = '<input aria-label="Field" style="opacity:0">';
    const beforePassword = await page.names(`${hiddenCode}<button>Shown</button>`);
    await page.fillPassword();
    const checks: Record<string, boolean> = { notListedBeforePassword: !beforePassword.includes("Field") };
    for (const [name, html] of Object.entries(NOT_LISTED)) {
      const names = await page.names(`${html}<button>Shown</button>`);
      checks[`${name}NotListed`] = !names.includes("Field");
    }
    checks.listed = (await page.names(`${hiddenCode}<button>Shown</button>`)).includes("Field");
    checks.listIsBounded =
      (await page.names(`${hiddenCode.repeat(30)}<button>Shown</button>`)).filter((name) => name === "Field").length ===
      10;
    const rows = Array.from({ length: 250 }, (_, index) => `<button>${index}</button>`).join("");
    checks.listedOnLongPage = (await page.names(`${rows}${hiddenCode}`)).includes("Field");
    const palette = await page.names(
      '<p>Page</p><div role="dialog" aria-hidden="true" style="position:fixed;inset:0;background:#fff"><input aria-label="Authenticator code"></div><button style="position:fixed;top:0;z-index:2">Verify</button>',
    );
    const typed = await page.call("type", { target: (await page.read()).field, text: "find", mode: "replace" });
    checks.drawnDialogFieldStaysUsable =
      typed.success && palette.filter((name) => name === "Authenticator code").length === 1;
    checks.hiddenPageStillRead = (
      await page.names(`${hiddenCode}<main aria-hidden="true"><button>Main</button></main>`)
    ).includes("Main");
    checks.formFieldNamesKept = (
      await page.names(
        `<form><input name="matches"><input name="getRootNode"><input name="parentElement"><input name="textContent">${hiddenCode}</form>`,
      )
    ).includes("Field");
    await page.names('<input aria-label="Authenticator code"><button>Verify</button>');
    const { field, verify } = await page.read();
    await page.contents.executeJavaScript("document.querySelector('#other input').style.opacity = 0; true", true);
    const faded = await page.call("click", { target: field });
    checks.fadedFieldIsNotVisible = !faded.success && faded.text.includes("no longer visible");
    checks.fadedFieldNotFilled = await page.prepare("authenticator", field, verify).then(
      (handoff) => {
        handoff.cancel();
        return false;
      },
      () => true,
    );
    return checks;
  });
}

type Page = ReturnType<typeof pageDriver>;

async function withPage<T>(browser: BrowserHost, url: string, run: (page: Page) => Promise<T>): Promise<T> {
  const tab = await runCauseEffect(browser.open(url, "secret-thread", "secret-agent"));
  try {
    const contents = webContents.getAllWebContents().find((item) => item.getURL() === url);
    if (!contents) throw new Error(`Missing hidden code fixture ${url}.`);
    await waitForPresentedFrame(contents);
    return await run(pageDriver(browser, tab.id, contents));
  } finally {
    await runCauseEffect(browser.close(tab.id));
  }
}

function pageDriver(browser: BrowserHost, tabId: string, contents: WebContents) {
  const params = (tool: string, args: FixtureArguments): DynamicToolCallParams => ({
    namespace: "openbot_browser",
    tool,
    threadId: "secret-thread",
    ownerAgentId: "secret-agent",
    turnId: "secret-turn",
    callId: `hidden-code-${crypto.randomUUID()}`,
    arguments: { tabId, ...args },
  });
  const prepare = (method: string, target: FixtureTarget, submitTarget: FixtureTarget) =>
    runCauseEffect(
      browser.prepareSecret(params("submit_secret", { method, targets: [target], submission: "click", submitTarget })),
    );
  const css = (selector: string) => ({ kind: "css", selector });
  return {
    contents,
    prepare,
    call: async (tool: string, args: FixtureArguments) => {
      const result = await runCauseEffect(browser.handleDynamicTool(params(tool, args)));
      const text = result.contentItems.map((item) => (item.type === "inputText" ? item.text : "")).join(" ");
      return { success: result.success, text };
    },
    fillPassword: async () => {
      const handoff = await prepare("password", css("#password"), css("#next"));
      await runCauseEffect(handoff.submit(PASSWORD, true));
    },
    read: async () => {
      const read = await runCauseEffect(browser.snapshot(tabId));
      const target = (name: string) => {
        const element = read.elements.find((item) => item.name === name);
        if (!element) throw new Error(`${name} has no ref in ${contents.getURL()}.`);
        return { kind: "ref", ref: element.ref, revision: read.revision };
      };
      return { field: target("Authenticator code"), verify: target("Verify"), snapshot: JSON.stringify(read) };
    },
    names: async (html: string) => {
      await contents.executeJavaScript(
        `document.querySelector('#other')?.remove(); document.querySelector('#step').style.display = 'none'; document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div id="other">${html}</div>`)}); document.querySelector('#other dialog')?.showModal(); true`,
        true,
      );
      const { elements } = await runCauseEffect(browser.snapshot(tabId));
      return elements.map((element) => element.name);
    },
  };
}
