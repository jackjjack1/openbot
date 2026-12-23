import type { BrowserDesktopApi, BrowserTab } from "@openbot/contracts/ipc";
import { createEffect, onCleanup } from "solid-js";

type ControlRuntime = Pick<BrowserDesktopApi, "takeControl" | "releaseControl">;

const RECENT_PRESS_MS = 60_000;

interface BrowserPressHoldDeps {
  offered: () => boolean;
  tab: () => BrowserTab | undefined;
  toolTurn: (tab: BrowserTab) => string | undefined;
  activeTurnId: () => string | null | undefined;
  asksForPage: (tab: BrowserTab) => boolean;
  runtime: () => ControlRuntime;
}

export function createBrowserPressHold(deps: BrowserPressHoldDeps) {
  const toolTurns = new Map<string, string>();
  const held = new Map<string, ControlRuntime>();
  const chatTurns = new Map<string, string>();
  let pressed: { tabId: string; at: number } | null = null;

  const canHold = (tab: BrowserTab) =>
    deps.offered() && !tab.userControl && !tab.elementNotes?.picking && !held.has(tab.id) && !deps.asksForPage(tab);

  const release = (tabId: string, runtime: ControlRuntime) => {
    held.delete(tabId);
    void runtime.releaseControl(tabId).catch(() => undefined);
  };

  const releaseExcept = (shownTabId: string | null) => {
    for (const [tabId, runtime] of [...held]) if (tabId !== shownTabId) release(tabId, runtime);
  };

  async function hold(tabId: string) {
    const runtime = deps.runtime();
    held.set(tabId, runtime);
    try {
      await runtime.takeControl(tabId);
    } catch {
      held.delete(tabId);
      return;
    }
    if (!held.has(tabId)) release(tabId, runtime);
  }

  createEffect(
    () => {
      const tab = deps.offered() ? deps.tab() : undefined;
      return {
        tabId: tab?.id ?? null,
        turnId: tab ? deps.toolTurn(tab) : undefined,
        activeTurnId: deps.activeTurnId() ?? undefined,
        controlled: tab?.userControl === true,
        asked: tab !== undefined && deps.asksForPage(tab),
        available: tab !== undefined && canHold(tab),
      };
    },
    ({ tabId, turnId, activeTurnId, controlled, asked, available }, previous) => {
      if (tabId !== null && previous?.tabId === tabId && previous.controlled && !controlled && held.delete(tabId))
        pressed = null;
      releaseExcept(asked ? null : tabId);
      if (asked) pressed = null;
      if (tabId === null) return;
      if (turnId === undefined) {
        const chatTurn = chatTurns.get(tabId);
        const runtime = held.get(tabId);
        if (runtime && chatTurn !== undefined && chatTurn !== activeTurnId) release(tabId, runtime);
        return;
      }
      toolTurns.set(tabId, turnId);
      if (turnId === activeTurnId) chatTurns.set(tabId, turnId);
      else chatTurns.delete(tabId);
      if (pressed?.tabId !== tabId || !available) return;
      const recent = Date.now() - pressed.at < RECENT_PRESS_MS;
      pressed = null;
      if (recent) void hold(tabId);
    },
  );
  onCleanup(() => releaseExcept(null));

  return {
    press() {
      const tab = deps.tab();
      if (!tab || tab.elementNotes?.picking || deps.asksForPage(tab)) return;
      pressed = { tabId: tab.id, at: Date.now() };
      if (!canHold(tab)) return;
      const usedIn = toolTurns.get(tab.id);
      if (deps.toolTurn(tab) !== undefined || (usedIn !== undefined && usedIn === deps.activeTurnId()))
        void hold(tab.id);
    },
    leave() {
      pressed = null;
    },
    keep(tabId: string) {
      held.delete(tabId);
    },
  };
}
