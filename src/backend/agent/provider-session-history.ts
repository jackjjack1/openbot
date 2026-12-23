import type { Dirent } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { AgentProviderId } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { piAgentDirectory } from "../process-confinement";

export type SessionHistoryEnvironment = Readonly<Record<string, string | undefined>>;

export interface SessionHistory {
  provider: AgentProviderId;
  externalSessionId: string;
  environments: readonly SessionHistoryEnvironment[];
}

export interface SessionHistoryOutcome {
  provider: AgentProviderId;
  deleted: boolean;
  code?: string;
}

const CLAUDE_SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sessionHistoryInFiles(provider: AgentProviderId): boolean {
  return provider === "claude" || provider === "pi";
}

export function deleteSessionHistoryFiles(sessions: readonly SessionHistory[]): Effect.Effect<SessionHistoryOutcome[]> {
  return Effect.promise(async () => [
    ...(await deleteClaudeTranscripts(sessions.filter((session) => session.provider === "claude"))),
    ...(await Promise.all(sessions.filter((session) => session.provider === "pi").map(deletePiSession))),
  ]);
}

async function deleteClaudeTranscripts(sessions: readonly SessionHistory[]): Promise<SessionHistoryOutcome[]> {
  const ids = new Set(sessions.map((session) => session.externalSessionId).filter((id) => CLAUDE_SESSION_ID.test(id)));
  if (ids.size === 0) return sessions.map(() => ({ provider: "claude", deleted: false }));
  const roots = new Set(sessions.flatMap((session) => session.environments.map(claudeConfigDirectory)));
  let code: string | undefined;
  for (const root of roots) {
    const projects = join(root, "projects");
    for (const folder of await settled(() => foldersIn(projects), [])) {
      const path = join(projects, folder);
      for (const entry of await settled(() => readdir(path, { withFileTypes: true }), [])) {
        const id = entry.name.endsWith(".jsonl") ? entry.name.slice(0, -".jsonl".length) : entry.name;
        if (!ids.has(id) || (!entry.isFile() && !entry.isDirectory())) continue;
        await rm(join(path, entry.name), { recursive: true, force: true }).catch((error: unknown) => {
          code = errorCode(error) ?? "unknown";
        });
      }
    }
  }
  return sessions.map((session) =>
    ids.has(session.externalSessionId) && code === undefined
      ? { provider: "claude", deleted: true }
      : { provider: "claude", deleted: false, ...(code ? { code } : {}) },
  );

  async function settled<T>(read: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await read();
    } catch (error) {
      code = errorCode(error) ?? "unknown";
      return fallback;
    }
  }
}

async function deletePiSession(session: SessionHistory): Promise<SessionHistoryOutcome> {
  const sessionFile = session.externalSessionId;
  if (!isAbsolute(sessionFile) || !sessionFile.endsWith(".jsonl")) return { provider: "pi", deleted: false };
  const target = resolve(sessionFile);
  const inPiSessions = session.environments.some((environment) => {
    const path = relative(join(piAgentDirectory(environment), "sessions"), target);
    return path !== "" && !path.startsWith("..") && !isAbsolute(path);
  });
  if (!inPiSessions) return { provider: "pi", deleted: false };
  try {
    await rm(target, { force: true });
    return { provider: "pi", deleted: true };
  } catch (error) {
    return { provider: "pi", deleted: false, code: errorCode(error) ?? "unknown" };
  }
}

function claudeConfigDirectory(environment: SessionHistoryEnvironment): string {
  return environment.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude");
}

async function foldersIn(path: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (errorCode(error) === "ENOENT") return [];
    throw error;
  }
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
}
