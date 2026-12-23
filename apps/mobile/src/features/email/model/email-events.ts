import type { EmailSyncStatus } from "@openbot/contracts/ipc";
import type { RemoteTeamEvent } from "@openbot/team-client/remote-peer";

type EmailHostEvent =
  | { type: "changed" }
  | { type: "templates" }
  | { type: "resync" }
  | { type: "sync"; accounts: EmailSyncStatus[] };

type EmailEventListener = (serverId: string, event: EmailHostEvent) => void;

const listeners = new Set<EmailEventListener>();

function emailHostEvent(event: RemoteTeamEvent): EmailHostEvent | null {
  if (event.type === "email-changed") return { type: "changed" };
  if (event.type === "email-templates-changed") return { type: "templates" };
  if (event.type === "email-sync-changed") return { type: "sync", accounts: event.accounts };
  if (event.type === "runtime-snapshot") return { type: "resync" };
  return null;
}

export function publishEmailEvent(serverId: string, event: RemoteTeamEvent): void {
  if (listeners.size === 0) return;
  const emailEvent = emailHostEvent(event);
  if (!emailEvent) return;
  for (const listener of listeners) listener(serverId, emailEvent);
}

export function subscribeEmailEvents(listener: EmailEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
