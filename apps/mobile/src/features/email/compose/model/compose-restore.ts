import { router } from "expo-router";
import type { ComposeSource } from "./compose-state";

const restores = new Map<string, ComposeSource>();
let lastRestore = 0;

export function readComposeRestore(id: string | undefined): ComposeSource | undefined {
  return id === undefined ? undefined : restores.get(id);
}

export function forgetComposeRestore(id: string | undefined): void {
  if (id !== undefined) restores.delete(id);
}

export function reopenCompose(source: ComposeSource): void {
  lastRestore += 1;
  const id = `restore-${lastRestore}`;
  restores.set(id, source);
  router.push({ pathname: "/email-compose", params: { serverId: source.serverId, restore: id } });
}
