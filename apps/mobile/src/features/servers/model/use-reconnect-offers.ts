import type { MessagingConnection } from "@openbot/contracts/ipc";
import { useEffect, useRef, useState } from "react";
import { connectsAgain } from "@/features/servers/model/connectors";

const RECONNECT_OFFER_MS = 30_000;

function idsOf(connections: readonly MessagingConnection[]): string {
  return connections.map((connection) => connection.workspaceId).join(" ");
}

export function useReconnectOffers(connections: readonly MessagingConnection[]) {
  const waiting = idsOf(connections.filter(connectsAgain));
  const reconnecting = idsOf(connections.filter((connection) => connection.state === "reconnecting"));
  const ready = connections.length > 0;
  const watching = useRef(false);
  const [since, setSince] = useState<ReadonlyMap<string, number>>(new Map());
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const at = Date.now();
    const downAtOpen = new Set(watching.current ? [] : reconnecting.split(" "));
    if (ready) watching.current = true;
    setSince(
      (earlier) =>
        new Map(waiting ? waiting.split(" ").map((id) => [id, earlier.get(id) ?? (downAtOpen.has(id) ? 0 : at)]) : []),
    );
    setNow(at);
  }, [waiting, reconnecting, ready]);
  useEffect(() => {
    const waits = [...since.values()].map((at) => at + RECONNECT_OFFER_MS - now).filter((wait) => wait > 0);
    if (waits.length === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(...waits));
    return () => clearTimeout(timer);
  }, [since, now]);
  return {
    offers: (connection: MessagingConnection) => {
      const at = since.get(connection.workspaceId);
      return connectsAgain(connection) && at !== undefined && now - at >= RECONNECT_OFFER_MS;
    },
    restart: (connection: MessagingConnection) => {
      if (!connectsAgain(connection)) return;
      const at = Date.now();
      setNow(at);
      setSince((earlier) => new Map(earlier).set(connection.workspaceId, at));
    },
  };
}
