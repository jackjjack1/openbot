import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { redactText } from "@openbot/logging";
import { Effect } from "effect";
import { ConversationRuntime } from "../src/backend/agent/conversation-runtime";
import {
  type RoutineHooks,
  RoutineScheduler,
  type RoutineSchedulerOptions,
} from "../src/backend/agent/routine-scheduler";
import { AgentRoutineStore } from "../src/backend/agent-routine-store";
import { AgentStore } from "../src/backend/agent-store";
import { AgentWaitStore } from "../src/backend/agent-waits/agent-wait-store";
import { AgentWaits } from "../src/backend/agent-waits/agent-waits";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { RoutineTimer } from "../src/backend/routine-timer";
import { routineTestThreads } from "./routine-test-threads";

type Services = Pick<RoutineSchedulerOptions, "store" | "mailbox" | "conversation">;
type TestHooks = Partial<
  Pick<
    RoutineHooks,
    | "emit"
    | "emitError"
    | "redactMcp"
    | "excludedAgents"
    | "usageLimited"
    | "routineThread"
    | "forkRun"
    | "checkScriptSkips"
    | "queueHold"
    | "waitsForBackup"
  >
>;

export function startTestScheduler(services: Services, options: TestHooks = {}) {
  const { store, mailbox } = services;
  const idle = () => false;
  const ignore = () => {};
  const waitOptions = {
    hasRoutine: () => true,
    ownsRoutine: () => true,
    isSideThread: idle,
    requireKnownAgent: ignore,
    emit: ignore,
  };
  const waits = new AgentWaits({
    mailbox,
    hooks: waitOptions,
    store: new AgentWaitStore({ database: store.database }),
  });
  const hooks: RoutineHooks = {
    listAgents: () => store.list(),
    excludedAgents: () => new Set(),
    isRunning: idle,
    usageLimited: idle,
    emit: ignore,
    emitQueue: ignore,
    emitError: ignore,
    syncMailboxMessages: ignore,
    queueHold: () => null,
    scheduleDrain: ignore,
    awaitDrain: () => undefined,
    interrupt: () => Effect.void,
    waitThread: () => null,
    routineThread: () => null,
    routineDeleted: () => Effect.void,
    checkScriptSkips: () => Effect.succeed(false),
    forkRun(work) {
      Effect.runFork(work);
    },
    ...options,
  };
  const timer = new RoutineTimer(() => [], idle, hooks.emitError);
  const scheduler = new RoutineScheduler({ ...services, waits, timer, hooks, timezone: () => "UTC" });
  return { scheduler, timer };
}

const defaultProfile = {
  name: "Schedule fixture",
  description: "Synthetic schedule fixture",
  avatarSeed: "routine-due",
};

interface ProfileOptions {
  profile?: typeof defaultProfile;
  newAgent?: boolean;
  hooks?: Pick<TestHooks, "emit" | "redactMcp" | "checkScriptSkips" | "queueHold" | "waitsForBackup">;
}

export async function openFixture(root: string, options: ProfileOptions = {}) {
  const state = join(root, "state");
  const database = new OpenBotDatabase(state);
  const errors: string[] = [];
  const limited = new Set<string>();
  let runtime: ConversationRuntime | undefined;
  let clock: RoutineTimer | undefined;
  function close() {
    try {
      clock?.dispose();
      runtime?.dispose();
    } finally {
      database.close();
    }
  }
  try {
    const store = new AgentStore(state, join(root, "home"), database);
    const mailbox = new MailboxStore(state, store.sharedRoot, database);
    await runCauseEffect(store.initialize());
    await runCauseEffect(mailbox.initialize());
    const profile = options.profile ?? defaultProfile;
    const existing = options.newAgent ? undefined : store.list().at(0);
    const agent = existing ?? (await runCauseEffect(store.createAgent({ ...profile, avatarHue: null })));
    const conversation = new ConversationRuntime(
      store,
      () => {},
      () => store.list(),
    );
    runtime = conversation;
    const { scheduler, timer } = startTestScheduler(
      { store, mailbox, conversation },
      {
        emitError: (code) => errors.push(code),
        routineThread: routineTestThreads(store, mailbox, conversation),
        usageLimited: (agentId) => limited.has(agentId),
        ...options.hooks,
      },
    );
    clock = timer;
    return {
      close,
      scheduler,
      agentId: agent.id,
      errors,
      database,
      mailbox,
      store,
      limited,
      runs: new AgentRoutineStore(database),
      timer,
      conversation,
    };
  } catch (failure) {
    close();
    throw failure;
  }
}

export function fixtureText(text: string, paths: Iterable<string>) {
  let safe = redactText(text);
  for (const path of [...paths, resolve(import.meta.dirname, ".."), homedir()]) {
    const escaped = JSON.stringify(path).slice(1, -1);
    safe = safe.replaceAll(path, "[private-root]").replaceAll(escaped, "[private-root]");
  }
  return safe;
}
