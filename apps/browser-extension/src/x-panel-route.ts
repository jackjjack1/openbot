import { isDynamicRecord } from "@openbot/contracts/runtime-values";

type PanelRoute = "online" | number | null;

export async function askPanels<T>(
  decode: (value: unknown) => T,
  windowIds: readonly number[],
  preferredWindowId: number | undefined,
  send: (panel: PanelRoute) => Promise<unknown>,
): Promise<{ answer: T } | null> {
  const ask = async (panel: PanelRoute) => {
    const value = await send(panel).catch(() => undefined);
    return isDynamicRecord(value) ? { answer: decode(value) } : null;
  };
  const online = await ask("online");
  if (online) return online;
  const preferred = windowIds.find((id) => id === preferredWindowId);
  return ask(preferred ?? windowIds.at(-1) ?? null);
}

export function onlineHostAfter(
  onlineHostId: string | null,
  update: { hostId: string; state: "connecting" | "online" | "offline" },
): string | null {
  if (update.state === "online") return update.hostId;
  return update.hostId === onlineHostId ? null : onlineHostId;
}

export function panelReply(
  message: unknown,
  panel: { online: boolean; windowId: number | null },
): "silent" | "answer" | "wake" {
  const route = isDynamicRecord(message) ? message.panel : null;
  if (route === "online") return panel.online ? "answer" : "silent";
  if (typeof route === "number" && route !== panel.windowId) return "silent";
  return panel.online ? "answer" : "wake";
}
