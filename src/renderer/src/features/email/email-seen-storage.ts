import { isDynamicRecord } from "@openbot/contracts/runtime-values";

export const EMAIL_SEEN_STORAGE_KEY = "openbot:email-seen";

export type SeenInboxes = Readonly<Record<string, number>>;

function readAll(): Record<string, SeenInboxes> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(EMAIL_SEEN_STORAGE_KEY) ?? "{}");
    if (!isDynamicRecord(parsed)) return {};
    const servers: Record<string, SeenInboxes> = {};
    for (const [serverId, inboxes] of Object.entries(parsed)) {
      if (!isDynamicRecord(inboxes)) continue;
      const seen: Record<string, number> = {};
      for (const [accountId, uid] of Object.entries(inboxes)) if (typeof uid === "number") seen[accountId] = uid;
      servers[serverId] = seen;
    }
    return servers;
  } catch {
    return {};
  }
}

export function readSeenInboxes(serverId: string): SeenInboxes {
  return readAll()[serverId] ?? {};
}

export function saveSeenInboxes(serverId: string, seen: SeenInboxes): void {
  try {
    window.localStorage.setItem(EMAIL_SEEN_STORAGE_KEY, JSON.stringify({ ...readAll(), [serverId]: seen }));
  } catch {}
}
