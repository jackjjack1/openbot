import { z } from "zod";

const SHOWN_NOTICES_STORAGE_KEY = "openbot:server-version-notices:v1";
const shownNoticesSchema = z.record(z.string(), z.string());

export interface ServerVersionPair {
  serverId: string;
  clientVersion: string;
  hostVersion: string;
}

const shownThisSession = new Map<string, string>();

function readShownNotices(): Record<string, string> {
  try {
    const parsed = shownNoticesSchema.safeParse(
      JSON.parse(window.localStorage.getItem(SHOWN_NOTICES_STORAGE_KEY) ?? "{}"),
    );
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function claimServerVersionNotice(pair: ServerVersionPair, knownServerIds: ReadonlySet<string>): boolean {
  const versions = `${pair.clientVersion} ${pair.hostVersion}`;
  const stored = readShownNotices();
  if ((shownThisSession.get(pair.serverId) ?? stored[pair.serverId]) === versions) return false;
  shownThisSession.set(pair.serverId, versions);
  const kept = Object.entries(stored).filter(([serverId]) => knownServerIds.has(serverId));
  try {
    window.localStorage.setItem(
      SHOWN_NOTICES_STORAGE_KEY,
      JSON.stringify({ ...Object.fromEntries(kept), [pair.serverId]: versions }),
    );
  } catch {}
  return true;
}
