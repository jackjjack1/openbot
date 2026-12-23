import { isDynamicRecord, isOneOf, isString } from "../runtime-values";
import { withChannelTaskWaitsV2 } from "./channel-task-waits-v2";
import { CHANNEL_ROUTES } from "./channels-v1";
import { teamRoutePathname } from "./route-pathname";
import type { TeamProtocolV2Json } from "./webrtc-framing";

export const CHANNEL_TASK_WAITS_V3_CAPABILITY = "channel-task-waits-v3";

const IDENTIFIER_LIMIT = 128;
const QUEUE_HOLDS = ["task-limit", "agent-restarting", "server-busy", "agent-busy", "one-turn"] as const;

function identifier(value: unknown): value is string {
  return isString(value) && value.length > 0 && value.length <= IDENTIFIER_LIMIT;
}

function invalid(): never {
  throw new Error("Invalid channel task waits.");
}

export function withChannelTaskWaitsV3(
  path: string,
  projected: TeamProtocolV2Json,
  source: unknown,
  agentWorking = false,
): TeamProtocolV2Json {
  if (teamRoutePathname(path) !== CHANNEL_ROUTES.read) return projected;
  if (!isDynamicRecord(projected) || !isDynamicRecord(source) || !Array.isArray(source.waits))
    return withChannelTaskWaitsV2(path, projected, source, agentWorking);
  const held = source.waits.filter((wait) => isDynamicRecord(wait) && wait.reason === "queue-held");
  const others = source.waits.filter((wait) => !held.includes(wait));
  const base = withChannelTaskWaitsV2(path, projected, { ...source, waits: others }, agentWorking);
  if (held.length === 0 || !isDynamicRecord(base)) return base;
  const tasks = Array.isArray(base.tasks) ? base.tasks.flatMap((task) => (isDynamicRecord(task) ? [task] : [])) : [];
  const earlier = Array.isArray(base.waits) ? base.waits : [];
  const seen = new Set(
    earlier.flatMap((wait) => (isDynamicRecord(wait) && isString(wait.taskId) ? [wait.taskId] : [])),
  );
  if (earlier.length + held.length > tasks.length) invalid();
  const projectedHeld = held.map((wait): TeamProtocolV2Json => {
    if (!isDynamicRecord(wait) || !identifier(wait.taskId) || !identifier(wait.agentId) || seen.has(wait.taskId))
      invalid();
    seen.add(wait.taskId);
    const task = tasks.find((item) => item.id === wait.taskId);
    if (task?.state !== "queued" || task.ownerAgentId !== wait.agentId) invalid();
    if (wait.hold === undefined) return { taskId: wait.taskId, agentId: wait.agentId, reason: "queue-held" };
    if (!isOneOf(QUEUE_HOLDS, wait.hold)) invalid();
    return { taskId: wait.taskId, agentId: wait.agentId, reason: "queue-held", hold: wait.hold };
  });
  return { ...base, waits: [...earlier, ...projectedHeld] };
}
