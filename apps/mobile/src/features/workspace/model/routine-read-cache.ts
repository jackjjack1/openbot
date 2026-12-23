import type { TeamApiRequest } from "@openbot/team-client/team-api-requests";
import type { QueryScope } from "@/features/workspace/model/query-keys";

const MAX_READS = 256;
const SHARED_ROUTINE_READ_MS = 15_000;

const routineReads = new Map<string, { serverId: string; until: number; read: Promise<unknown> }>();

let cleanup: ReturnType<typeof setTimeout> | null = null;

function scheduleCleanup() {
  if (cleanup) return;
  cleanup = setTimeout(() => {
    cleanup = null;
    const now = Date.now();
    for (const [key, entry] of routineReads) {
      if (entry.until <= now) routineReads.delete(key);
      else if (entry.until !== Infinity) scheduleCleanup();
    }
  }, SHARED_ROUTINE_READ_MS);
}

export function forgetRoutineReads(serverId?: string): void {
  for (const [key, entry] of routineReads)
    if (serverId === undefined || entry.serverId === serverId) routineReads.delete(key);
}

export function sharedRoutineReads(
  scope: QueryScope,
  serverId: string,
  request: TeamApiRequest,
  retain = true,
): TeamApiRequest {
  return (method, path, decode, body, upload) => {
    const key = JSON.stringify([...scope, serverId, method, path, body ?? null]);
    const now = Date.now();
    const known = routineReads.get(key);
    if (known && known.until > now) return known.read.then(decode);
    if (known) routineReads.delete(key);
    if (routineReads.size >= MAX_READS) {
      const oldest = routineReads.keys().next().value;
      if (oldest !== undefined) routineReads.delete(oldest);
    }
    const read = request(method, path, (value) => value, body, upload);
    const entry = { serverId, until: Infinity, read };
    routineReads.set(key, entry);
    const remove = () => {
      if (routineReads.get(key) === entry) routineReads.delete(key);
    };
    void read.then(() => {
      if (retain && routineReads.get(key) === entry) {
        entry.until = Date.now() + SHARED_ROUTINE_READ_MS;
        scheduleCleanup();
      } else remove();
    }, remove);
    return read.then(decode);
  };
}
