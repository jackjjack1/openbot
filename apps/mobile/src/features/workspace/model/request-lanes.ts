import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { AGENT_TASKS_ROUTES } from "@openbot/contracts/team-protocol/agent-tasks-v1";
import { AGENT_THREAD_BRANCHES_ROUTES } from "@openbot/contracts/team-protocol/agent-thread-branches-v1";
import { AGENT_THREAD_READS_ROUTES } from "@openbot/contracts/team-protocol/agent-thread-reads-v1";
import { CHANNEL_ROUTES } from "@openbot/contracts/team-protocol/channels-v1";
import { MCP_ROUTES } from "@openbot/contracts/team-protocol/mcp-v1";
import { PROVIDER_ACCOUNTS_ROUTES } from "@openbot/contracts/team-protocol/provider-accounts-v1";
import { ROUTINES_ONCE_ROUTES } from "@openbot/contracts/team-protocol/routines-once-v1";
import { SKILL_LIBRARY_ROUTES } from "@openbot/contracts/team-protocol/skill-library-v1";
import { SKILLS_ADMIN_ROUTES } from "@openbot/contracts/team-protocol/skills-admin-v1";
import { USAGE_CREDITS_ROUTES } from "@openbot/contracts/team-protocol/usage-credits-v1";

const postReads = new Set<string>([
  CHANNEL_ROUTES.routines,
  PROVIDER_ACCOUNTS_ROUTES.usage,
  ...[
    AGENT_TASKS_ROUTES,
    AGENT_THREAD_READS_ROUTES,
    AGENT_THREAD_BRANCHES_ROUTES,
    PROVIDER_ACCOUNTS_ROUTES,
    ROUTINES_ONCE_ROUTES,
    SKILL_LIBRARY_ROUTES,
    SKILLS_ADMIN_ROUTES,
    USAGE_CREDITS_ROUTES,
  ].map(({ list }) => list),
]);

const getReads = new Set<string>([
  MCP_ROUTES.list,
  TEAM_API_ROUTES.agents.usage,
  TEAM_API_ROUTES.analytics,
  TEAM_API_ROUTES.browser.tabs,
]);

const BACKGROUND_READS_IN_FLIGHT = 2;

function isBackgroundRead(method: string, path: string) {
  const query = path.indexOf("?");
  const endpoint = query < 0 ? path : path.slice(0, query);
  if (method === "POST") return postReads.has(endpoint);
  if (method !== "GET") return false;
  if (getReads.has(endpoint)) return true;
  const parts = endpoint.split("/");
  if (parts[0] !== "" || parts[1] !== "v1" || parts[2] !== "agents" || !parts[3]) return false;
  const resource = parts[4];
  if (parts.length === 5) return resource === "skills" || resource === "routines" || resource === "avatar";
  return parts.length === 7 && resource === "routines" && Boolean(parts[5]) && parts[6] === "runs";
}

export const attachmentDownloadKey = (serverId: string, attachmentId: string) => `${serverId}\n${attachmentId}`;

export interface DownloadQueue {
  run<T>(key: string, task: () => Promise<T>, tapped?: boolean): Promise<T>;
  prioritize(key: string): void;
}

interface WaitingDownload {
  key: string;
  start: () => void;
}

export const SMALL_DOWNLOADS_IN_FLIGHT = 3;

export function createDownloadQueue(inFlight = 1): DownloadQueue {
  let running = 0;
  const tappedTasks: WaitingDownload[] = [];
  const otherTasks: WaitingDownload[] = [];
  const otherLimit = inFlight > 1 ? inFlight - 1 : inFlight;
  function startWaiting() {
    for (;;) {
      const next =
        running < inFlight && tappedTasks.length
          ? tappedTasks.shift()
          : running < otherLimit
            ? otherTasks.shift()
            : undefined;
      if (!next) return;
      running += 1;
      next.start();
    }
  }
  return {
    async run(key, task, tapped = false) {
      if (running >= (tapped ? inFlight : otherLimit))
        await new Promise<void>((start) => (tapped ? tappedTasks : otherTasks).push({ key, start }));
      else running += 1;
      try {
        return await task();
      } finally {
        running -= 1;
        startWaiting();
      }
    },
    prioritize(key) {
      const index = otherTasks.findIndex((waiting) => waiting.key === key);
      if (index < 0) return;
      tappedTasks.push(...otherTasks.splice(index, 1));
      startWaiting();
    },
  };
}

function createRequestLimiter(limit: number) {
  const backlog: Array<() => void> = [];
  let available = limit;
  function release() {
    available++;
    backlog.pop()?.();
  }
  return function schedule<T>(run: () => Promise<T>) {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        available--;
        try {
          void run().finally(release).then(resolve, reject);
        } catch (error) {
          release();
          reject(error);
        }
      };
      if (available > 0) start();
      else backlog.push(start);
    });
  };
}

export function createReadScheduler() {
  const background = createRequestLimiter(BACKGROUND_READS_IN_FLIGHT);
  return <T>(method: string, path: string, send: () => Promise<T>) =>
    isBackgroundRead(method, path) ? background(send) : send();
}
