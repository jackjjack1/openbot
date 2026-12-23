import { useIsFocused } from "expo-router";
import { useRef } from "react";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { useAppForeground } from "@/shared/lib/use-app-foreground";

export function useOrderVisit(serverId: string, listId: string): string | null {
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const online = useMobileWorkspaceSelector((current) =>
    current.servers.some((server) => server.id === serverId && server.state === "online"),
  );
  return focused && foreground && online ? `${serverId}:${listId}` : null;
}

interface HeldOrder<Order> {
  visit: string;
  extend: (held: Order | null) => Order;
  order: Order;
}

export function useHeldOrder<Order>(
  visit: string | null,
  settled: boolean,
  extend: (held: Order | null) => Order,
): Order | null {
  const held = useRef<HeldOrder<Order> | null>(null);
  const previous = held.current?.visit === visit ? held.current : null;
  if (visit === null || (!previous && !settled)) held.current = null;
  else if (previous?.extend !== extend) held.current = { visit, extend, order: extend(previous?.order ?? null) };
  return held.current?.order ?? null;
}
