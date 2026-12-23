import { mock } from "bun:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import type { AgentTask, AgentTasksSnapshot } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { AGENT_TASKS_CAPABILITY, AGENT_TASKS_ROUTES } from "@openbot/contracts/team-protocol/agent-tasks-v1";
import {
  AGENT_THREAD_BRANCHES_CAPABILITY,
  AGENT_THREAD_BRANCHES_ROUTES,
} from "@openbot/contracts/team-protocol/agent-thread-branches-v1";
import type { TeamApiRequest } from "@openbot/team-client/team-api-requests";
import { createTaskReadScreen } from "../apps/mobile/scripts/task-read-screen";
import { type QueryScope, queryKeys } from "../apps/mobile/src/features/workspace/model/query-keys";
import { createReadScheduler } from "../apps/mobile/src/features/workspace/model/request-lanes";
import { applyTaskEvent } from "../apps/mobile/src/features/workspace/model/task-cache";
import { queryClient as client } from "../apps/mobile/src/shared/lib/query-client";

const root = resolve(import.meta.dirname, "..");
const mobile = join(root, "apps/mobile/src");
const out = join(root, ".openbot-build/mobile-task-reads-e2e");
const require = createRequire(import.meta.url);
const { JSDOM }: { JSDOM: new () => { window: Window } } = require("jsdom");
const dom = new JSDOM();
Object.assign(globalThis, { window: dom.window, document: dom.window.document });
const scope: QueryScope = ["local", "member", 1];
let sessionScope = scope;
const serverId = "host";
const agents = Array.from({ length: 9 }, (_, index) => ({ id: `agent-${index}`, serverId }));
const ids = agents.map((agent) => agent.id);
const server = { id: serverId, state: "online" };
const key = (agentId: string) => queryKeys.agentTasks(scope, serverId, agentId);
const stored = (agentId: string) => client.getQueryData<AgentTasksSnapshot>(key(agentId));
const snapshots = new Map<string, AgentTasksSnapshot>();
const requests: string[] = [];
const schedule = createReadScheduler();
let foreground = true;
let enabled = true;
let failRead = false;
let hold: ReturnType<typeof Promise.withResolvers<void>> | undefined;
let holdBranches: ReturnType<typeof Promise.withResolvers<void>> | undefined;
let branchReads = 0;
let pending = 0;
let peak = 0;

function task(agentId: string, id: string, state: AgentTask["state"]): AgentTask {
  return {
    id,
    agentId,
    threadId: id,
    origin: "user",
    title: id,
    state,
    outcome: null,
    hold: null,
    activeTurnId: null,
    progress: null,
    error: null,
    queuedMessages: [],
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    closedAt: null,
  };
}

for (const agentId of ids) {
  const state = agentId === "agent-8" ? "idle" : "running";
  const snapshot = { agentId, tasks: [task(agentId, agentId, state)], limit: 4 };
  snapshots.set(agentId, snapshot);
  client.setQueryData(key(agentId), snapshot);
}

const teamApi: TeamApiRequest = (method, path, decode, body) => {
  assert.ok(isDynamicRecord(body) && typeof body.agentId === "string");
  const agentId = body.agentId;
  return schedule(method, path, async () => {
    if (path === AGENT_THREAD_BRANCHES_ROUTES.list) {
      branchReads++;
      const branches = snapshots
        .get(agentId)
        ?.tasks.filter((entry) => entry.id.startsWith("new"))
        .map(({ id }) => ({
          taskId: id,
          sourceTaskId: null,
          sourceTitle: null,
          sourceMessageId: "source",
          throughMessageId: "through",
        }));
      if (holdBranches) await holdBranches.promise;
      return decode({ branches });
    }
    assert.equal(path, AGENT_TASKS_ROUTES.list);
    const snapshot = snapshots.get(agentId);
    requests.push(agentId);
    pending++;
    peak = Math.max(peak, pending);
    try {
      if (hold) await hold.promise;
      if (failRead) throw new Error("The host is offline.");
      return decode(snapshot);
    } finally {
      pending--;
    }
  });
};

mock.module("expo-crypto", () => ({}));
mock.module(join(mobile, "shared/lib/text.ts"), () => ({ currentText: () => ({ t: (name: string) => name }) }));
mock.module(join(mobile, "shared/lib/use-app-foreground.ts"), () => ({ useAppForeground: () => foreground }));
mock.module(join(mobile, "features/workspace/model/agent-avatar-cache.ts"), () => ({
  savedAgentAvatar: () => null,
  saveUploadedAvatar: () => undefined,
}));
mock.module(join(mobile, "features/auth/context/mobile-session-context.tsx"), () => ({
  useQueryScope: () => [...sessionScope],
}));
const {
  createHostRequestActions,
}: {
  createHostRequestActions: (options: {
    queryScope: QueryScope;
    queryClient: typeof client;
    teamApi: () => TeamApiRequest;
    capabilities: Map<string, string[]>;
  }) => { actions: { loadAgentTasks: (agentId: string, serverId: string) => Promise<AgentTasksSnapshot> } };
} = await import(join(mobile, "features/workspace/context/host-request-actions.ts"));
const capabilities = new Map([[serverId, [AGENT_TASKS_CAPABILITY, AGENT_THREAD_BRANCHES_CAPABILITY]]]);
const { actions } = createHostRequestActions({
  queryScope: scope,
  queryClient: client,
  teamApi: () => teamApi,
  capabilities,
});
const workspace = {
  ...actions,
  agents,
  activeServer: server,
  servers: [server],
  hiddenAgents: [],
  canUseTasks: () => enabled,
  canReadThreads: () => false,
  canReadThreadUnread: () => false,
};
const read = () => workspace;
mock.module(join(mobile, "features/workspace/context/mobile-workspace-context.tsx"), () => ({
  useMobileWorkspaceReader: () => read,
  useMobileWorkspaceActions: () => actions,
  useMobileWorkspaceSelector: (select: (value: typeof workspace) => unknown) => select(workspace),
}));
const { useHomeThreadState }: { useHomeThreadState: (id: string, agents: readonly string[]) => void } = await import(
  join(mobile, "features/workspace/components/use-home-thread-state.ts")
);
const { useServerTaskLists }: { useServerTaskLists: (id: string) => { retry: (() => void) | null } } = await import(
  join(mobile, "features/servers/model/use-server-tasks.ts")
);

const threads: { retry: (() => void) | null } = { retry: null };
function Home() {
  useHomeThreadState(serverId, ids);
  return null;
}
function Threads() {
  threads.retry = useServerTaskLists(serverId).retry;
  return null;
}
const { render, unmount } = createTaskReadScreen(Home, Threads);
async function until(test: () => boolean) {
  const limit = performance.now() + 5000;
  while (!test()) {
    if (performance.now() > limit) throw new Error("The phone task reads did not settle.");
    await new Promise<void>((done) => setImmediate(done));
  }
}
const settle = () => until(() => client.isFetching() === 0 && pending === 0);
const checks: { name: string; passed: boolean; count?: number }[] = [];
function check(name: string, passed: boolean, count?: number) {
  checks.push(count === undefined ? { name, passed } : { name, passed, count });
}
function publish(tasks: AgentTask[]) {
  const snapshot = { agentId: "agent-0", tasks, limit: 4 };
  snapshots.set(snapshot.agentId, snapshot);
  applyTaskEvent(client, scope, serverId, { type: "agent-tasks-changed", snapshot });
}

try {
  render();
  await settle();
  check(
    "Home reads only the eight running lists",
    requests.length === 8 && !requests.includes("agent-8"),
    requests.length,
  );
  const start = requests.length;
  for (let frame = 0; frame < 12; frame++) {
    publish([{ ...task("agent-0", "agent-0", "running"), progress: String(frame) }]);
    render();
    await settle();
  }
  check("Progress and Home renders start no extra reads", requests.length === start, requests.length - start);
  const offline = requests.length;
  server.state = "offline";
  render();
  await settle();
  check("The offline server gets no reads", requests.length === offline);
  const before = requests.length;
  hold = Promise.withResolvers<void>();
  server.state = "online";
  render();
  await until(() => pending === 2);
  let checkStarted = false;
  const connection = schedule("GET", TEAM_API_ROUTES.compatibility, async () => {
    checkStarted = true;
  });
  check("The connection check starts with both background reads busy", checkStarted && pending === 2);
  for (let frame = 0; frame < 12; frame++) render();
  hold.resolve();
  hold = undefined;
  await connection;
  await settle();
  check("The running lists refresh once on reconnect", requests.length === before + 8, requests.length - before);
  const afterReconnect = requests.length;
  foreground = false;
  render();
  render();
  await settle();
  check("Home does not refresh tasks in the background", requests.length === afterReconnect);
  enabled = false;
  foreground = true;
  render();
  await settle();
  check("Home does not refresh tasks on a server without tasks", requests.length === afterReconnect);
  enabled = true;
  foreground = false;
  render();
  const background = requests.length;
  foreground = true;
  render();
  await settle();
  check(
    "A return to the same connection refreshes the running lists",
    requests.length === background + 8,
    requests.length - background,
  );

  const target = { queryKey: key("agent-0"), exact: true };
  hold = Promise.withResolvers<void>();
  const first = requests.length;
  peak = 0;
  const fetching = client.refetchQueries(target);
  await until(() => pending === 1);
  const added = task("agent-0", "new", "running");
  publish([added, task("agent-0", "agent-0", "idle")]);
  publish([{ ...added, state: "closed" }]);
  hold.resolve();
  hold = undefined;
  await fetching;
  await settle();
  const latest = stored("agent-0")?.tasks;
  check("A new task shares a pending read", peak === 1 && requests.length === first + 1, requests.length - first);
  check(
    "A late reply cannot restore a removed task or reopen a closed task",
    latest?.length === 1 && latest[0]?.state === "closed",
  );
  check("The new task has its branch link", latest?.[0]?.branch?.sourceMessageId === "source");
  holdBranches = Promise.withResolvers<void>();
  const beforeBranches = branchReads;
  const beforeList = requests.length;
  const linking = client.refetchQueries(target);
  await until(() => branchReads > beforeBranches);
  const second = task("agent-0", "new-2", "running");
  publish([second, added]);
  publish([{ ...second, progress: "latest" }]);
  holdBranches.resolve();
  holdBranches = undefined;
  await linking;
  await settle();
  check(
    "A task added during a branch read refreshes only the links",
    requests.length === beforeList + 1 && branchReads === beforeBranches + 2,
  );
  const linked = stored("agent-0")?.tasks;
  check(
    "Later progress and the new branch stay together",
    linked?.length === 1 && linked[0]?.progress === "latest" && linked[0].branch?.sourceMessageId === "source",
  );
  const readsBeforeAdditions = requests.length;
  const linksBeforeAdditions = branchReads;
  holdBranches = Promise.withResolvers<void>();
  const adding = client.refetchQueries(target);
  const additions = [second];
  for (const id of ["new-3", "new-4"]) {
    await until(() => branchReads === linksBeforeAdditions + additions.length);
    additions.unshift(task("agent-0", id, "running"));
    publish([...additions]);
    holdBranches.resolve();
    holdBranches = Promise.withResolvers<void>();
  }
  await until(() => branchReads === linksBeforeAdditions + additions.length || client.isFetching(target) === 0);
  publish(additions.map((entry) => ({ ...entry, progress: "latest" })));
  holdBranches.resolve();
  holdBranches = undefined;
  await adding;
  await settle();
  const linkedAfterAdditions = stored("agent-0")?.tasks;
  check(
    "Successive additions refresh only branch links and progress starts no further read",
    requests.length === readsBeforeAdditions + 1 &&
      branchReads === linksBeforeAdditions + additions.length &&
      linkedAfterAdditions?.length === additions.length &&
      linkedAfterAdditions.every((entry) => entry.progress === "latest" && entry.branch?.sourceMessageId === "source"),
    linkedAfterAdditions?.filter((entry) => entry.branch).length,
  );
  capabilities.set(serverId, [AGENT_TASKS_CAPABILITY]);
  hold = Promise.withResolvers<void>();
  const oldHost = client.refetchQueries(target);
  await until(() => pending === 1);
  publish([{ ...added, state: "idle", outcome: "completed" }]);
  hold.resolve();
  hold = undefined;
  await oldHost;
  await settle();
  check("Hosts without branches keep the latest completion", stored("agent-0")?.tasks[0]?.outcome === "completed");
  failRead = true;
  await client.refetchQueries(target);
  await until(() => threads.retry !== null);
  failRead = false;
  hold = Promise.withResolvers<void>();
  const retry = threads.retry;
  assert.ok(retry);
  const beforeRetry = requests.length;
  retry();
  retry();
  await until(() => pending > 0);
  hold.resolve();
  hold = undefined;
  await settle();
  check(
    "Repeated retry taps share one request",
    requests.length === beforeRetry + 1 && client.getQueryState(key("agent-0"))?.status === "success",
    requests.length - beforeRetry,
  );
  const previous = requests.length;
  sessionScope = ["local", "member", 2];
  render(false);
  await settle();
  check("A new session does not load the old session's tasks", requests.length === previous);
  sessionScope = scope;
  render(false);
  await settle();
  check(
    "The original session refreshes only the seven remaining running lists",
    requests.length === previous + 7,
    requests.length - previous,
  );
} finally {
  hold?.resolve();
  holdBranches?.resolve();
  unmount();
  client.clear();
  dom.window.close();
  await mkdir(out, { recursive: true });
  const report = { checks, reads: requests.length, branchReads };
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
  process.stdout.write(`${JSON.stringify(report)}\n`);
}
assert.ok(
  checks.every((item) => item.passed),
  "The phone task read checks failed.",
);
