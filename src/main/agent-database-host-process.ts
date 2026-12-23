import { statSync } from "node:fs";
import { join } from "node:path";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { Effect } from "effect";
import { utilityProcess } from "electron";
import {
  AGENT_DATABASE_LIMITS,
  type AgentDatabaseHostMessage,
  type AgentDatabaseHostProcess,
  type AgentDatabaseResponse,
} from "../backend/agent-data/agent-database-protocol";
import { checkDatabaseIntegrityInWorker, isDamagedDatabaseCode } from "../backend/database/database-check-worker";
import type { DamagedIndexes } from "../backend/database/index-repair";

const logger = createOpenBotLogger("database-check");

const OUTPUT_TAIL_CHARS = 1_900;

export function spawnAgentDatabaseHost(): AgentDatabaseHostProcess {
  const child = utilityProcess.fork(join(__dirname, "agent-database-host.js"), [], {
    serviceName: "OpenBot databases",
    stdio: ["ignore", "ignore", "pipe"],
  });
  let output = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-OUTPUT_TAIL_CHARS);
  });
  return {
    send: (request) => child.postMessage(request),
    onMessage: (listener) => {
      child.on("message", (message: AgentDatabaseHostMessage) => listener(message));
    },
    onExit: (listener) => {
      child.once("exit", (code) => listener(code));
    },
    recentOutput: () => output.trim(),
    kill: () => {
      child.kill();
    },
  };
}

export function checkDatabaseIntegrityOffMainThread(
  databasePath: string,
  usesHost: boolean,
): Effect.Effect<readonly unknown[] | null> {
  return (usesHost ? checkDatabaseIntegrityInHost(databasePath) : Effect.succeed(null)).pipe(
    Effect.flatMap((problems) =>
      problems === null ? checkDatabaseIntegrityInWorker(databasePath) : Effect.succeed(problems),
    ),
  );
}

function checkDatabaseIntegrityInHost(databasePath: string): Effect.Effect<readonly unknown[] | null> {
  return askDatabaseHost("integrity-check", databasePath).pipe(
    Effect.map((response) => {
      if (response === null) return null;
      if (response.ok) return response.result.rows.map((row) => row[0]);
      if (isDamagedDatabaseCode(response.failure.sqliteCode)) return [response.failure.message];
      logger.warn("The database check process could not run the check.", response.failure);
      return null;
    }),
  );
}

export function findDamagedIndexesInHost(databasePath: string): Effect.Effect<DamagedIndexes | null> {
  return Effect.suspend(() => askDatabaseHost("index-check", databasePath, indexCheckDeadlineMs(databasePath))).pipe(
    Effect.map((response) => {
      if (response === null) return null;
      if (response.ok) {
        const { rows } = response.result;
        const estimatedMs = rows.reduce((total, row) => total + Number(row[1]), 0);
        return {
          names: rows.map((row) => String(row[0])),
          estimatedMs,
          tooLarge: estimatedMs > AGENT_DATABASE_LIMITS.longestRepairMs,
        };
      }
      logger.warn("The database check process found no index damage that it can name.", response.failure);
      const { sqliteCode } = response.failure;
      return sqliteCode === undefined || isDamagedDatabaseCode(sqliteCode)
        ? { names: [], estimatedMs: 0, tooLarge: false }
        : null;
    }),
  );
}

function indexCheckDeadlineMs(databasePath: string): number {
  const gigabytes = (statSync(databasePath, { throwIfNoEntry: false })?.size ?? 0) / 1024 ** 3;
  return AGENT_DATABASE_LIMITS.indexCheckDeadlineMs + gigabytes * AGENT_DATABASE_LIMITS.indexCheckDeadlinePerGigabyteMs;
}

function askDatabaseHost(
  kind: "integrity-check" | "index-check",
  databasePath: string,
  answerDeadlineMs?: number,
): Effect.Effect<AgentDatabaseResponse | null> {
  return Effect.callback<AgentDatabaseResponse | null>((resume) => {
    let host: AgentDatabaseHostProcess;
    try {
      host = spawnAgentDatabaseHost();
    } catch (error) {
      logger.warn("Could not start the database check process.", toLogValue(error));
      resume(Effect.succeed(null));
      return;
    }
    let settled = false;
    const settle = (response: AgentDatabaseResponse | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      host.kill();
      resume(Effect.succeed(response));
    };
    let deadline = setTimeout(() => {
      logger.warn("The database check process did not start in time.");
      settle(null);
    }, AGENT_DATABASE_LIMITS.hostStartDeadlineMs);
    host.onMessage((message) => {
      if (!("kind" in message)) {
        settle(message);
        return;
      }
      clearTimeout(deadline);
      if (answerDeadlineMs !== undefined)
        deadline = setTimeout(() => {
          logger.warn("The database check process did not end the check in time.");
          settle(null);
        }, answerDeadlineMs);
      host.send({ kind, id: 1, databasePath });
    });
    host.onExit(() => {
      if (!settled) logger.warn("The database check process stopped before the check ended.");
      settle(null);
    });
    return Effect.sync(() => settle(null));
  });
}
