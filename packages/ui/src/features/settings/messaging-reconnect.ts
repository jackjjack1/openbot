import type { MessagingConnection } from "@openbot/contracts/ipc";
import { createEffect, createMemo, createSignal, untrack } from "solid-js";

const RECONNECT_OFFER_MS = 30_000;

function connectsAgain(connection: MessagingConnection): boolean {
  return connection.state === "reconnecting" || connection.state === "connecting";
}

export function channelReconnecting(connections: readonly MessagingConnection[]): boolean {
  return connections.some(connectsAgain);
}

export function createReconnectOffers(
  connections: () => readonly MessagingConnection[],
  onReconnect: (workspaceId: string) => void,
) {
  const waiting = createMemo(() =>
    connections()
      .filter(connectsAgain)
      .map((connection) => connection.workspaceId)
      .join(" "),
  );
  const loaded = createMemo(() => connections().length > 0);
  const [since, setSince] = createSignal<ReadonlyMap<string, number>>(new Map());
  const [now, setNow] = createSignal(Date.now());
  let watching = false;
  createEffect(
    () => ({ workspaceIds: waiting(), ready: loaded() }),
    ({ ready }) => {
      const at = Date.now();
      const opened = !watching;
      if (ready) watching = true;
      const earlier = untrack(since);
      const startOf = (connection: MessagingConnection) =>
        opened && connection.state === "reconnecting" ? 0 : (earlier.get(connection.workspaceId) ?? at);
      setSince(
        new Map(
          untrack(connections)
            .filter(connectsAgain)
            .map((connection) => [connection.workspaceId, startOf(connection)]),
        ),
      );
    },
  );
  createEffect(
    () => ({ starts: since(), checked: now() }),
    ({ starts }) => {
      const waits = [...starts.values()].map((at) => at + RECONNECT_OFFER_MS - Date.now()).filter((wait) => wait > 0);
      if (waits.length === 0) return;
      const timer = setTimeout(() => setNow(Date.now()), Math.min(...waits));
      return () => clearTimeout(timer);
    },
  );
  return {
    offers: (connection: MessagingConnection) => {
      const at = since().get(connection.workspaceId);
      return connectsAgain(connection) && at !== undefined && now() - at >= RECONNECT_OFFER_MS;
    },
    reconnect: (connection: MessagingConnection) => {
      if (connectsAgain(connection)) setSince((starts) => new Map(starts).set(connection.workspaceId, Date.now()));
      onReconnect(connection.workspaceId);
    },
  };
}
