import { join } from "node:path";
import {
  emptyRetentionCounts,
  type RetentionKind,
  type RetentionPolicy,
  type RetentionPreview,
} from "@openbot/contracts/ipc";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { Cause, Clock, Duration, Effect, Schema, Semaphore } from "effect";
import type { DeletedEventCursor } from "../database/deleted-event-scrub";
import type { MailboxStore } from "../mailbox-store";
import type { OpenBotDatabase } from "../openbot-database";
import {
  FILE_USE_START,
  type FileMarks,
  type FileUse,
  type FileUsePage,
  fileUsePage,
  isFileId,
  marksForRecheck,
} from "./file-uses";
import { RetentionProgress } from "./retention-progress";
import {
  type AgedThread,
  type ExpiredThread,
  type ExpiredWorkflowHistory,
  isExpired,
  type MessageCursor,
  type RetentionCutoffs,
  RetentionQueries,
  retentionCutoffs,
} from "./retention-queries";

const logger = createOpenBotLogger("retention");

const PROGRESS_FILE = "openbot-retention-progress-v1.json";
const MESSAGE_BATCH = 100;
const RUN_BATCH = 100;
const FILE_BATCH = 50;
const SWEEP_REST = 4;
const PREVIEW_REST = 1;
const SHORTEST_REST = Duration.millis(5);

export class RetentionFailed extends Schema.TaggedError<RetentionFailed>()("RetentionFailed", {
  cause: Schema.Defect(),
}) {}

type Port<A> = Effect.Effect<A, { readonly cause: unknown }>;

interface ChannelExpiry {
  count: number;
  next: number | null;
}

export interface RetentionPorts {
  agents: () => ReadonlyArray<{ id: string; threadId: string | null }>;
  waitsForUser: (agentId: string, threadId: string) => boolean;
  idleThreadsBefore: (before: string) => number;
  archiveIdleThreads: () => void;
  threadInUse: (thread: ExpiredThread) => boolean;
  deleteThread: (thread: ExpiredThread, expired: () => boolean) => Port<void>;
  archiveMemory: (agentId: string, memoryId: string) => void;
  deleteMemory: (agentId: string, memoryId: string) => void;
  expireMessages: (input: {
    agentId: string;
    threadId: string;
    messageIds: readonly string[];
    expired: () => boolean;
  }) => Port<"busy" | "deleted">;
  messagesExpired: (agentId: string, threadId: string) => void;
  channelIds: () => readonly string[];
  countChannelMessages: (channelId: string, before: string, after: number) => ChannelExpiry;
  expireChannelMessages: (
    channelId: string,
    before: string,
    after: number,
    allowed: () => boolean,
  ) => Port<ChannelExpiry>;
  runsExpired: () => void;
  savedFiles: () => ReadonlySet<string>;
  filesDeleted: () => void;
}

export interface RetentionSweepOptions {
  database: OpenBotDatabase;
  mailbox: Pick<MailboxStore, "messageFileIds" | "listStoredFiles" | "deleteStoredFiles">;
  policy: () => RetentionPolicy;
  ports: RetentionPorts;
}

interface Expiry {
  message: (use: Extract<FileUse, { kind: "message" }>) => boolean;
  channel: (createdAt: string) => boolean;
  history: ExpiredWorkflowHistory;
}

const NOTHING_EXPIRES: Expiry = {
  message: () => false,
  channel: () => false,
  history: { runIds: new Set(), stepIds: new Set() },
};

export class RetentionSweep {
  readonly #database: OpenBotDatabase;
  readonly #mailbox: RetentionSweepOptions["mailbox"];
  readonly #policy: () => RetentionPolicy;
  readonly #ports: RetentionPorts;
  readonly #queries: RetentionQueries;
  readonly #progress: RetentionProgress;
  readonly #running = Semaphore.makeUnsafe(1);
  readonly #previewing = Semaphore.makeUnsafe(1);

  constructor(options: RetentionSweepOptions) {
    this.#database = options.database;
    this.#mailbox = options.mailbox;
    this.#policy = options.policy;
    this.#ports = options.ports;
    this.#queries = new RetentionQueries(options.database);
    this.#progress = new RetentionProgress(join(options.database.userDataPath, PROGRESS_FILE));
  }

  preview(policy: RetentionPolicy): Effect.Effect<RetentionPreview, RetentionFailed> {
    return this.#previewing.withPermit(this.#count(policy));
  }

  run(): Effect.Effect<void> {
    return this.#running.withPermit(
      this.#sweep().pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() => logger.warn("Data retention cleanup stopped.", toLogValue(Cause.squash(cause)))),
        ),
      ),
    );
  }

  readonly #count = Effect.fn("RetentionSweep.preview")(function* (
    this: RetentionSweep,
    policy: RetentionPolicy,
  ): Effect.fn.Return<RetentionPreview, RetentionFailed> {
    const cutoffs = retentionCutoffs(policy, Date.now());
    const step = <A>(operation: () => A) => this.#step(operation, PREVIEW_REST);
    const archive = emptyRetentionCounts();
    const remove = emptyRetentionCounts();
    const has = new Set(policy.kinds);
    if (has.has("threads")) {
      archive.threads = yield* step(() => this.#ports.idleThreadsBefore(cutoffs.archive));
      remove.threads = (yield* step(() => this.#expiredThreads(cutoffs))).length;
    }
    if (has.has("memories")) {
      archive.memories = (yield* step(() => this.#queries.unusedMemories(cutoffs))).length;
      remove.memories = (yield* step(() => this.#queries.expiredMemories(cutoffs))).length;
    }
    for (const kind of ["main", "runs"] as const)
      if (has.has(kind))
        for (const thread of yield* step(() => this.#agedThreads(kind, cutoffs.delete)))
          remove[kind] += yield* step(() => this.#queries.countExpiredMessages(thread));
    if (has.has("channels"))
      for (const channelId of yield* step(() => this.#ports.channelIds()))
        for (let after: number | null = 0; after !== null; ) {
          const from: number = after;
          const page: ChannelExpiry = yield* step(() =>
            this.#ports.countChannelMessages(channelId, cutoffs.delete, from),
          );
          remove.channels += page.count;
          after = page.next;
        }
    const history = yield* this.#expiredWorkflows(policy, cutoffs, PREVIEW_REST);
    if (has.has("runs")) {
      remove.runs += history.runIds.size + history.stepIds.size;
      for (const owner of ["agent", "channel"] as const)
        remove.runs += (yield* step(() => this.#queries.expiredRoutineRuns(owner, cutoffs.delete))).length;
    }
    const candidates = policy.files
      ? yield* this.#expiredFiles(policy, cutoffs, history, PREVIEW_REST)
      : new Set<string>();
    const stored = yield* step(() => {
      const sentByAgents = this.#mailbox.messageFileIds("agent");
      return this.#storedFiles(new Set([...candidates].filter((id) => !sentByAgents.has(id))));
    });
    return {
      archive,
      delete: remove,
      files: stored.length,
      fileBytes: stored.reduce((total, file) => total + file.size, 0),
    };
  }).bind(this);

  readonly #sweep = Effect.fn("RetentionSweep.run")(function* (
    this: RetentionSweep,
  ): Effect.fn.Return<void, { readonly cause: unknown }> {
    yield* this.#progress.load();
    for (const target of this.#progress.scrubs()) yield* this.#isolated("event scrub", this.#scrub(target));
    const policy = this.#policy();
    if (!policy.enabled || !policy.files) yield* this.#progress.setFiles(new Set());
    if (!policy.enabled) return;
    const cutoffs = retentionCutoffs(policy, Date.now());
    const active = () => samePolicy(policy, this.#policy());
    if (policy.files) {
      const history = yield* this.#expiredWorkflows(policy, cutoffs, SWEEP_REST);
      const files = yield* this.#expiredFiles(policy, cutoffs, history, SWEEP_REST);
      yield* this.#progress.setFiles(new Set([...this.#progress.files(), ...files]));
    }
    const sections: Record<RetentionKind, () => Port<void>> = {
      threads: () => this.#sweepThreads(cutoffs, active),
      memories: () => this.#sweepMemories(cutoffs, active),
      main: () => this.#sweepMessages("main", cutoffs, active),
      channels: () => this.#sweepChannels(cutoffs, active),
      runs: () => this.#sweepRuns(cutoffs, active),
    };
    for (const kind of policy.kinds) if (active()) yield* this.#isolated(kind, sections[kind]());
    if (active()) yield* this.#deleteFiles(active);
  }).bind(this);

  readonly #sweepThreads = Effect.fn("RetentionSweep.threads")(function* (
    this: RetentionSweep,
    cutoffs: RetentionCutoffs,
    active: () => boolean,
  ): Effect.fn.Return<void, RetentionFailed> {
    yield* this.#step(() => this.#ports.archiveIdleThreads());
    for (const thread of yield* this.#step(() => this.#expiredThreads(cutoffs))) {
      const expired = () => active() && this.#expiredThreads(cutoffs, thread.threadId).length > 0;
      if (!active()) return;
      if (!(yield* this.#step(expired))) continue;
      yield* this.#attempt("side thread", this.#ports.deleteThread(thread, expired));
    }
  }).bind(this);

  readonly #sweepMemories = Effect.fn("RetentionSweep.memories")(function* (
    this: RetentionSweep,
    cutoffs: RetentionCutoffs,
    active: () => boolean,
  ): Effect.fn.Return<void, RetentionFailed> {
    for (const { agentId, memoryId } of yield* this.#step(() => this.#queries.expiredMemories(cutoffs)))
      yield* this.#attempt(
        "memory",
        attempted(() => {
          if (active() && this.#queries.expiredMemories(cutoffs, memoryId).length > 0)
            this.#ports.deleteMemory(agentId, memoryId);
        }),
      );
    for (const { agentId, memoryId } of yield* this.#step(() => this.#queries.unusedMemories(cutoffs)))
      yield* this.#attempt(
        "memory",
        attempted(() => {
          if (active() && this.#queries.unusedMemories(cutoffs, memoryId).length > 0)
            this.#ports.archiveMemory(agentId, memoryId);
        }),
      );
  }).bind(this);

  readonly #sweepMessages = Effect.fn("RetentionSweep.messages")(function* (
    this: RetentionSweep,
    kind: "main" | "channels" | "runs",
    cutoffs: RetentionCutoffs,
    active: () => boolean,
  ): Effect.fn.Return<void, RetentionFailed> {
    for (const thread of yield* this.#step(() => this.#agedThreads(kind, cutoffs.delete))) {
      if (!active()) return;
      yield* this.#isolated("chat", this.#expireThreadMessages(thread, active));
    }
  }).bind(this);

  readonly #expireThreadMessages = Effect.fn("RetentionSweep.threadMessages")(function* (
    this: RetentionSweep,
    thread: AgedThread,
    active: () => boolean,
  ): Effect.fn.Return<void, { readonly cause: unknown }> {
    const { agentId, threadId } = thread;
    const target = { scope: "thread", ownerId: threadId } as const;
    let after: MessageCursor | null = null;
    let changed = false;
    while (active()) {
      const cursor: MessageCursor | null = after;
      const page: MessageCursor[] = yield* this.#step(() =>
        this.#queries.expiredMessages(thread, cursor, MESSAGE_BATCH),
      );
      after = page.at(-1) ?? null;
      if (!after) break;
      yield* this.#progress.startScrub(target);
      const messageIds = page.map((message) => message.id);
      const outcome = yield* this.#attempt(
        "page of messages",
        this.#ports.expireMessages({
          agentId,
          threadId,
          messageIds,
          expired: () =>
            active() && !this.#ports.waitsForUser(agentId, threadId) && this.#queries.allExpired(thread, messageIds),
        }),
      );
      if (outcome !== "deleted") break;
      changed = true;
    }
    if (changed) yield* this.#step(() => this.#ports.messagesExpired(agentId, threadId));
    yield* this.#scrub(target);
  }).bind(this);

  readonly #sweepChannels = Effect.fn("RetentionSweep.channels")(function* (
    this: RetentionSweep,
    cutoffs: RetentionCutoffs,
    active: () => boolean,
  ): Effect.fn.Return<void, RetentionFailed> {
    yield* this.#sweepMessages("channels", cutoffs, active);
    for (const channelId of yield* this.#step(() => this.#ports.channelIds())) {
      if (!active()) return;
      yield* this.#isolated("channel", this.#expireChannel(channelId, cutoffs.delete, active));
    }
  }).bind(this);

  readonly #expireChannel = Effect.fn("RetentionSweep.channel")(function* (
    this: RetentionSweep,
    channelId: string,
    before: string,
    active: () => boolean,
  ): Effect.fn.Return<void, { readonly cause: unknown }> {
    const target = { scope: "channel", ownerId: channelId } as const;
    let after: number | null = 0;
    while (after !== null && active()) {
      const from: number = after;
      const due: ChannelExpiry = yield* this.#step(() => this.#ports.countChannelMessages(channelId, before, from));
      after = due.next;
      if (due.count === 0) continue;
      yield* this.#progress.startScrub(target);
      after = (yield* this.#rested(this.#ports.expireChannelMessages(channelId, before, from, active))).next;
    }
    yield* this.#scrub(target);
  }).bind(this);

  readonly #sweepRuns = Effect.fn("RetentionSweep.runs")(function* (
    this: RetentionSweep,
    cutoffs: RetentionCutoffs,
    active: () => boolean,
  ): Effect.fn.Return<void, RetentionFailed> {
    yield* this.#sweepMessages("runs", cutoffs, active);
    const before = cutoffs.delete;
    let removed = 0;
    for (const owner of ["agent", "channel"] as const) {
      const byRoutine = new Map<string, string[]>();
      for (const { routineId, runId } of yield* this.#step(() => this.#queries.expiredRoutineRuns(owner, before))) {
        const runIds = byRoutine.get(routineId);
        if (runIds) runIds.push(runId);
        else byRoutine.set(routineId, [runId]);
      }
      for (const [routineId, runIds] of byRoutine) {
        if (!active()) break;
        const events = yield* this.#step(() => this.#queries.routineRunEvents(owner, routineId, runIds));
        for (const batch of batches(runIds, RUN_BATCH))
          if (active())
            removed += yield* this.#step(() => this.#queries.deleteRoutineRuns(owner, before, batch, events));
      }
    }
    for (const batch of batches(yield* this.#step(() => this.#queries.expiredWorkflowRuns(before)), RUN_BATCH))
      if (active()) removed += yield* this.#step(() => this.#queries.deleteWorkflowRuns(before, batch));
    for (const batch of batches(yield* this.#step(() => this.#queries.expiredStepTests(before)), RUN_BATCH))
      if (active()) removed += yield* this.#step(() => this.#queries.deleteStepTests(before, batch));
    if (removed > 0) yield* this.#step(() => this.#ports.runsExpired());
  }).bind(this);

  readonly #expiredWorkflows = Effect.fn("RetentionSweep.workflows")(function* (
    this: RetentionSweep,
    policy: RetentionPolicy,
    { delete: before }: RetentionCutoffs,
    rest: number,
  ): Effect.fn.Return<ExpiredWorkflowHistory, RetentionFailed> {
    if (!policy.kinds.includes("runs")) return NOTHING_EXPIRES.history;
    return {
      runIds: new Set(yield* this.#step(() => this.#queries.expiredWorkflowRuns(before), rest)),
      stepIds: new Set(yield* this.#step(() => this.#queries.expiredStepTests(before), rest)),
    };
  }).bind(this);

  readonly #expiredFiles = Effect.fn("RetentionSweep.files")(function* (
    this: RetentionSweep,
    policy: RetentionPolicy,
    cutoffs: RetentionCutoffs,
    history: ExpiredWorkflowHistory,
    rest: number,
  ): Effect.fn.Return<Set<string>, RetentionFailed> {
    const has = new Set(policy.kinds);
    const wholeThreads = new Set<string>();
    if (has.has("threads"))
      for (const { threadId } of yield* this.#step(() => this.#expiredThreads(cutoffs), rest))
        wholeThreads.add(threadId);
    const agedThreads = new Map<string, string>();
    for (const kind of ["main", "channels", "runs"] as const)
      if (has.has(kind))
        for (const { threadId, before } of yield* this.#step(() => this.#agedThreads(kind, cutoffs.delete), rest))
          agedThreads.set(threadId, before);
    const kept = yield* this.#step(() => this.#queries.keptMessages(), rest);
    const { expired, used } = yield* this.#fileUse(
      {
        message: ({ threadId, messageId, createdAt }) =>
          wholeThreads.has(threadId) || (createdAt < (agedThreads.get(threadId) ?? "") && !kept(threadId, messageId)),
        channel: (createdAt) => has.has("channels") && createdAt < cutoffs.delete,
        history,
      },
      rest,
    );
    return yield* this.#step(() => {
      const saved = this.#ports.savedFiles();
      return new Set([...expired].filter((id) => isFileId(id) && !used.has(id) && !saved.has(id)));
    }, rest);
  }).bind(this);

  readonly #fileUse = Effect.fn("RetentionSweep.fileUse")(function* (
    this: RetentionSweep,
    expires: Expiry,
    rest: number,
  ): Effect.fn.Return<{ expired: Set<string>; used: Set<string>; marks: FileMarks }, RetentionFailed> {
    const expired = new Set<string>();
    const used = new Set<string>();
    let marks = FILE_USE_START;
    for (let ended = false; !ended; ) {
      const from: FileMarks = marks;
      const page: FileUsePage = yield* this.#step(() => fileUsePage(this.#database.connection, from), rest);
      for (const use of page.uses)
        if (!expiresWith(use, expires)) used.add(use.fileId);
        else if (use.kind !== "workflow" || use.result) expired.add(use.fileId);
      marks = page.marks;
      ended = page.ended;
    }
    return { expired, used, marks };
  }).bind(this);

  readonly #deleteFiles = Effect.fn("RetentionSweep.deleteFiles")(function* (
    this: RetentionSweep,
    active: () => boolean,
  ): Effect.fn.Return<void, { readonly cause: unknown }> {
    if (this.#progress.files().size === 0) return;
    const { used, marks } = yield* this.#fileUse(NOTHING_EXPIRES, SWEEP_REST);
    const recheck = marksForRecheck(marks);
    const unused = (ids: readonly string[]): string[] => {
      if (!active()) return [];
      const saved = this.#ports.savedFiles();
      const inMessages = this.#mailbox.messageFileIds();
      const since = new Set(
        fileUsePage(this.#database.connection, recheck, Number.POSITIVE_INFINITY).uses.map((use) => use.fileId),
      );
      return ids.filter((id) => !used.has(id) && !saved.has(id) && !inMessages.has(id) && !since.has(id));
    };
    let removed = 0;
    const failed: string[] = [];
    for (const batch of batches([...this.#progress.files()], FILE_BATCH)) {
      if (!active()) break;
      const deleted = yield* this.#attempt("files", this.#mailbox.deleteStoredFiles(batch, unused));
      if (deleted === undefined) failed.push(...batch);
      else removed += deleted;
    }
    if (removed > 0) yield* this.#step(() => this.#ports.filesDeleted());
    if (active()) yield* this.#progress.setFiles(new Set(failed));
  }).bind(this);

  #expiredThreads(cutoffs: RetentionCutoffs, threadId: string | null = null): ExpiredThread[] {
    return this.#queries.expiredThreads(cutoffs, threadId).filter((thread) => !this.#ports.threadInUse(thread));
  }

  #agedThreads(kind: "main" | "channels" | "runs", before: string): AgedThread[] {
    const threads =
      kind === "runs"
        ? this.#queries.runThreads(before)
        : kind === "channels"
          ? this.#queries.channelThreads().map((thread) => ({ ...thread, before }))
          : this.#ports.agents().flatMap(({ id, threadId }) => (threadId ? [{ agentId: id, threadId, before }] : []));
    return threads.filter(({ agentId, threadId }) => !this.#ports.waitsForUser(agentId, threadId));
  }

  #storedFiles(ids: ReadonlySet<string>) {
    const files = new Map(this.#mailbox.listStoredFiles(ids).map(({ attachment }) => [attachment.id, attachment]));
    return [...files.values()];
  }

  readonly #scrub = Effect.fn("RetentionSweep.scrub")(function* (
    this: RetentionSweep,
    target: Pick<DeletedEventCursor, "scope" | "ownerId">,
  ): Effect.fn.Return<void, { readonly cause: unknown }> {
    if (!this.#progress.pendingScrub(target)) return;
    let cursor: DeletedEventCursor | null = target;
    while (cursor) {
      const current: DeletedEventCursor = cursor;
      cursor = yield* this.#step(() => this.#database.scrubDeletedEvents(current));
    }
    yield* this.#progress.endScrub(target);
  }).bind(this);

  #attempt<A>(what: string, operation: Port<A>): Effect.Effect<A | undefined> {
    return this.#rested(this.#isolated(what, operation));
  }

  #isolated<A>(what: string, operation: Port<A>): Effect.Effect<A | undefined> {
    return operation.pipe(
      Effect.catch(({ cause }) =>
        Effect.sync((): undefined => {
          logger.warn(`Data retention skipped: ${what}.`, toLogValue(cause));
        }),
      ),
    );
  }

  #step<A>(operation: () => A, rest = SWEEP_REST): Effect.Effect<A, RetentionFailed> {
    return this.#rested(attempted(operation), rest);
  }

  #rested<A, E>(operation: Effect.Effect<A, E>, rest = SWEEP_REST): Effect.Effect<A, E> {
    return Effect.gen(function* () {
      const started = yield* Clock.monotonicTimeNanos;
      const result = yield* operation;
      const worked = Duration.nanos((yield* Clock.monotonicTimeNanos) - started);
      yield* Effect.sleep(Duration.max(SHORTEST_REST, Duration.times(worked, rest)));
      return result;
    });
  }
}

function attempted<A>(operation: () => A): Effect.Effect<A, RetentionFailed> {
  return Effect.try({ try: operation, catch: (cause) => new RetentionFailed({ cause }) });
}

function expiresWith(use: FileUse, expires: Expiry): boolean {
  switch (use.kind) {
    case "message":
      return expires.message(use);
    case "channel":
      return !use.open && expires.channel(use.createdAt);
    case "workflow":
      return isExpired(expires.history, use);
  }
}

function batches(ids: readonly string[], size: number): string[][] {
  const result: string[][] = [];
  for (let index = 0; index < ids.length; index += size) result.push(ids.slice(index, index + size));
  return result;
}

function samePolicy(left: RetentionPolicy, right: RetentionPolicy): boolean {
  return (
    right.enabled &&
    left.files === right.files &&
    left.archiveDays === right.archiveDays &&
    left.deleteDays === right.deleteDays &&
    left.kinds.join() === right.kinds.join()
  );
}
