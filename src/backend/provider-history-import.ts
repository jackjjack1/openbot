import type { DatabaseSync } from "node:sqlite";
import {
  AGENT_WELCOME_ITEM_TYPE,
  type AgentProviderId,
  type ConversationMessage,
  ROUTINE_QUIET_ANSWER_ITEM_TYPE,
} from "@openbot/contracts/ipc";
import { Duration, Effect } from "effect";
import { generatedMediaKind } from "./agent/image-generation";
import { TOOL_VIEW_NOTE_ID_PREFIX } from "./agent/prompts";
import {
  isFillerAnswer,
  isNoResponseRequestedAnswer,
  isNoUpdateAnswer,
  isNoUpdateToolCall,
  isRoutineNoUpdateLookalike,
  isTextAnswer,
  keptQuietAnswer,
  quietNarration,
  quietTeammateTurnDelivery,
  teammateRequest,
  teammateUpdate,
} from "./agent/routine-quiet-runs";
import {
  isClaudeReasoning,
  mergeProviderHistoryMessages,
  messagesFromThreadItems,
  threadTurnBaseTime,
} from "./conversation-snapshots";
import { databaseRow, decodeConversationMessageJson, requiredStringColumn } from "./database/database-rows";
import type { ProviderHistoryItemCursor } from "./database/provider-history-store";
import type { DeliveryContext } from "./mailbox-store";
import { runIdOrigins } from "./message-run-ids";
import type { ThreadItem } from "./protocol";
import { type ProviderClientOperationError, providerFailure, providerSync } from "./provider-client-effects";
import type {
  ProviderHistoryConsumer,
  ProviderHistoryFragment,
  ProviderHistoryRequest,
  ReadProviderHistory,
} from "./provider-history";

interface ProviderHistoryImportDatabase {
  readonly connection: DatabaseSync;
  ensureProviderHistoryImport(input: {
    sessionId: string;
    threadId: string;
    provider: AgentProviderId;
    externalSessionId: string;
  }): { state: string; createdAt: string };
  stageProviderHistoryFragment(input: { sessionId: string; fragment: ProviderHistoryFragment }): {
    turnImported: boolean;
    rewroteItems: boolean;
    compactedItems: boolean;
  };
  dropCompactedProviderHistoryItems(sessionId: string, turnId: string): void;
  stagedProviderHistoryItems(input: {
    sessionId: string;
    turnId: string;
    afterIndex?: number;
    limit?: number;
  }): Array<{ itemIndex: number; item: ThreadItem }>;
  markProviderHistoryImportState(sessionId: string, state: "pending" | "active" | "complete" | "failed"): void;
  importProviderHistoryMessages(input: {
    sessionId: string;
    turnId: string;
    agentId: string;
    threadId: string;
    messages: readonly ConversationMessage[];
    throughItemIndex?: number;
    complete: boolean;
    detail?: unknown;
  }): void;
  compactImportedProviderHistoryTurn(
    sessionId: string,
    turnId: string,
    after?: ProviderHistoryItemCursor,
  ): ProviderHistoryItemCursor | null;
}

export interface ProviderHistoryImportInput {
  database: ProviderHistoryImportDatabase;
  readHistory: ReadProviderHistory;
  sessionId: string;
  provider: AgentProviderId;
  externalSessionId: string;
  agentId: string;
  publicThreadId: string;
  cwd?: string;
  retired?: boolean;
  findDelivery(deliveryId: string): DeliveryContext | null;
  findMessageDelivery(messageId: string): DeliveryContext | null;
  redactModelText(text: string): string;
  quietRoutineDelivery(deliveryId: string): boolean;
  quietTeammateThread?: boolean;
  continuesQuietRun?(delivery: DeliveryContext["delivery"]): boolean;
  skippableTaskReport?(deliveryId: string): boolean;
  requestAnswered?(deliveryId: string): boolean;
  requestReplied?(deliveryId: string): boolean;
  followsUpOwnAnswer?(delivery: DeliveryContext["delivery"]): boolean;
}

const IMPORT_SLICE_MS = 15;

export interface ProviderHistoryImportResult {
  turns: number;
  messages: number;
}

interface ProviderHistoryPartial {
  turnId: string;
  status?: string;
  startedAt?: number;
  itemOffset: number;
  baseTime?: number;
  complete: boolean;
  messages: readonly ConversationMessage[];
}

export function importProviderHistory(
  input: ProviderHistoryImportInput,
): Effect.Effect<ProviderHistoryImportResult, ProviderClientOperationError> {
  return Effect.gen(function* () {
    const current = yield* providerSync(() =>
      input.database.ensureProviderHistoryImport({
        sessionId: input.sessionId,
        threadId: input.publicThreadId,
        provider: input.provider,
        externalSessionId: input.externalSessionId,
      }),
    );
    const resumeKey = yield* providerSync(() => importResumeKey(input, current));
    let turns = 0;
    let messages = 0;
    let providerCovered = false;
    let turnWaits = false;
    const seenTurns = new Set<string>();
    const rewrittenTurns = new Set<string>();
    let sliceStarted = performance.now();
    const rest = Effect.gen(function* () {
      if (performance.now() - sliceStarted < IMPORT_SLICE_MS) return;
      yield* Effect.yieldNow;
      sliceStarted = performance.now();
    });
    const consume: ProviderHistoryConsumer = (fragment) =>
      Effect.gen(function* () {
        yield* rest;
        const staged = yield* providerSync(() =>
          input.database.stageProviderHistoryFragment({ sessionId: input.sessionId, fragment }),
        );
        if (!seenTurns.has(fragment.turnId)) {
          seenTurns.add(fragment.turnId);
          if (staged.rewroteItems) rewrittenTurns.add(fragment.turnId);
        }
        if (!fragment.complete) return true;
        providerCovered = true;
        if (staged.turnImported) return true;
        if (staged.compactedItems) {
          if (!rewrittenTurns.has(fragment.turnId)) {
            turnWaits = true;
            return true;
          }
          yield* providerSync(() => input.database.dropCompactedProviderHistoryItems(input.sessionId, fragment.turnId));
        }
        if (fragment.recordsOnly) {
          yield* providerSync(() =>
            input.database.importProviderHistoryMessages({
              sessionId: input.sessionId,
              turnId: fragment.turnId,
              agentId: input.agentId,
              threadId: input.publicThreadId,
              messages: [],
              complete: true,
              detail: {
                provider: input.provider,
                externalSessionId: input.externalSessionId,
                turnId: fragment.turnId,
                recordsOnly: true,
              },
            }),
          );
          turns += 1;
          return true;
        }
        const imported = yield* importCompletedTurn(input, fragment);
        turns += 1;
        messages += imported;
        return true;
      });

    yield* input
      .readHistory(
        {
          threadId: input.externalSessionId,
          ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
          items: "full",
          providerOnly: true,
          ...(resumeKey === undefined ? {} : { resumeKey }),
        } satisfies ProviderHistoryRequest,
        consume,
      )
      .pipe(
        Effect.tapError(() =>
          Effect.sync(() => {
            input.database.markProviderHistoryImportState(input.sessionId, "failed");
          }),
        ),
      );
    if (providerCovered || input.retired === true || current.state === "complete")
      yield* providerSync(() =>
        input.database.markProviderHistoryImportState(input.sessionId, turnWaits ? "active" : "complete"),
      );
    return { turns, messages };
  });
}

export function retiredSessionNeedsHistoryRead(
  imported: { state: string; updatedAt: string } | null,
  retiredAt: string,
): boolean {
  return imported?.state !== "complete" || imported.updatedAt < retiredAt;
}

const COMPACTION_PAUSE = Duration.millis(5);
const COMPACTION_REST = 9;

export interface ProviderHistoryCompactionResult {
  rows: number;
  bytes: number;
  batches: number;
}

export function compactImportedProviderHistory(
  database: {
    compactImportedProviderHistory(afterRowId: number): { lastRowId: number | null; rows: number; bytes: number };
  },
  pause: Duration.Duration = COMPACTION_PAUSE,
): Effect.Effect<ProviderHistoryCompactionResult, ProviderClientOperationError> {
  return Effect.gen(function* () {
    const result = { rows: 0, bytes: 0, batches: 0 };
    let afterRowId = 0;
    for (;;) {
      const started = performance.now();
      const batch = yield* providerSync(() => database.compactImportedProviderHistory(afterRowId));
      const worked = performance.now() - started;
      if (batch.lastRowId === null) return result;
      result.rows += batch.rows;
      result.bytes += batch.bytes;
      result.batches += 1;
      afterRowId = batch.lastRowId;
      yield* Effect.sleep(
        Duration.isZero(pause) ? pause : Duration.max(pause, Duration.millis(worked * COMPACTION_REST)),
      );
    }
  });
}

function importResumeKey(
  input: ProviderHistoryImportInput,
  current: { state: string; createdAt: string },
): string | undefined {
  if (current.state !== "complete") return undefined;
  const waiting = databaseRow(
    input.database.connection
      .prepare(
        `SELECT 1 AS waiting FROM provider_history_turns
         WHERE session_id = ? AND imported = 0 AND complete = 1 LIMIT 1`,
      )
      .get(input.sessionId),
  );
  return waiting ? undefined : `${input.sessionId}:${current.createdAt}`;
}

function continuationBaseTime(
  input: ProviderHistoryImportInput,
  turnId: string,
  page: readonly { itemIndex: number; item: ThreadItem }[],
): number | undefined {
  const storedTime = input.database.connection.prepare(
    "SELECT created_at FROM projection_thread_messages WHERE thread_id = ? AND message_id = ? AND turn_id = ?",
  );
  for (const { itemIndex, item } of page.toReversed()) {
    if (item.type !== "agentMessage" && item.type !== "userMessage" && !generatedMediaKind(item)) continue;
    const id = item.type === "userMessage" ? item.clientId : item.id;
    if (typeof id !== "string") continue;
    const row = databaseRow(storedTime.get(input.publicThreadId, id, turnId));
    if (!row) continue;
    const time = Date.parse(requiredStringColumn(row, "created_at"));
    if (Number.isFinite(time)) return time - itemIndex;
  }
}

function importCompletedTurn(
  input: ProviderHistoryImportInput,
  fragment: ProviderHistoryFragment,
): Effect.Effect<number, ProviderClientOperationError> {
  return Effect.gen(function* () {
    const answers = yield* routineTurnAnswers(input, fragment.turnId);
    const routine = fragment.status === undefined || fragment.status === "completed" ? answers.routine : "none";
    const routineKeep = routine === "none" ? null : keptRoutineMessage(routine, input.provider);
    const keep = answers.teammateUpdatesOnly
      ? (message: ConversationMessage) =>
          (routineKeep === null ? [message] : routineKeep(message)).flatMap(withoutNoResponseRequested)
      : routineKeep;
    const liveTurnId =
      fragment.liveTurnId ??
      (input.provider === "claude"
        ? storedPromptTurnId(input.database, input.publicThreadId, fragment.turnId)
        : null) ??
      fragment.turnId;
    const toLiveTurn = (message: ConversationMessage): ConversationMessage =>
      liveTurnId !== fragment.turnId && message.turnId === fragment.turnId
        ? { ...message, turnId: liveTurnId }
        : message;
    let importedCount = 0;
    let afterIndex = -1;
    let complete = false;
    let baseTime: number | undefined;
    while (!complete) {
      const page = yield* providerSync(() =>
        input.database.stagedProviderHistoryItems({
          sessionId: input.sessionId,
          turnId: fragment.turnId,
          afterIndex,
          limit: 50,
        }),
      );
      const last = page.at(-1);
      complete = page.length < 50;
      if (page.length > 0 && (!last || last.itemIndex <= afterIndex)) {
        return yield* Effect.fail(
          providerFailure(new Error("Provider history staging returned a repeated item index.")),
        );
      }
      const turn = {
        id: fragment.turnId,
        ...(fragment.status === undefined ? {} : { status: fragment.status }),
        ...(fragment.startedAt === undefined ? {} : { startedAt: fragment.startedAt }),
      };
      baseTime ??= threadTurnBaseTime(
        turn,
        page.map(({ item }) => item),
        input.findDelivery,
      );
      if (fragment.rootTurnId && page.length) {
        const stored = yield* providerSync(() => continuationBaseTime(input, liveTurnId, page));
        if (stored !== undefined) baseTime = Math.max(baseTime, stored);
      }
      const partial: ProviderHistoryPartial = {
        turnId: fragment.turnId,
        ...(fragment.status === undefined ? {} : { status: fragment.status }),
        ...(fragment.startedAt === undefined ? {} : { startedAt: fragment.startedAt }),
        itemOffset: page[0]?.itemIndex ?? afterIndex + 1,
        baseTime,
        complete,
        messages: messagesFromThreadItems(
          input.agentId,
          { ...turn, baseTime },
          page.map(({ item }) => item),
          page[0]?.itemIndex ?? afterIndex + 1,
          input.findDelivery,
          input.findMessageDelivery,
        ),
      };
      const pageMessages = (keep === null ? partial.messages : partial.messages.flatMap(keep)).map((message) =>
        maskedReply(toLiveTurn(message), input.redactModelText),
      );
      const first = page[0];
      const prompt = pageMessages[0];
      if (
        first?.itemIndex === 0 &&
        first.item.type === "userMessage" &&
        !first.item.clientId &&
        first.item.content?.every((part) => part.type === "text") &&
        prompt?.author === "user" &&
        prompt.id === first.item.id &&
        (yield* providerSync(() => matchesStoredWelcome(input, liveTurnId, prompt.text)))
      )
        pageMessages.shift();
      let reconciled = pageMessages;
      if (input.provider === "claude") {
        const previous = readStoredTurnMessages(input.database, input.publicThreadId, liveTurnId, pageMessages);
        reconciled = mergeProviderHistoryMessages(previous, pageMessages, input.provider);
      }
      yield* providerSync(() =>
        input.database.importProviderHistoryMessages({
          sessionId: input.sessionId,
          turnId: fragment.turnId,
          agentId: input.agentId,
          threadId: input.publicThreadId,
          messages: reconciled,
          ...(last === undefined ? {} : { throughItemIndex: last.itemIndex }),
          complete,
          detail: {
            provider: input.provider,
            externalSessionId: input.externalSessionId,
            turnId: fragment.turnId,
          },
        }),
      );
      importedCount += reconciled.length;
      if (last) afterIndex = last.itemIndex;
      if (page.length === 0) complete = true;
      yield* Effect.yieldNow;
    }
    if (input.provider === "codex" || input.provider === "claude") yield* compactTurn(input, fragment.turnId);
    return importedCount;
  });
}

function compactTurn(
  input: ProviderHistoryImportInput,
  turnId: string,
): Effect.Effect<void, ProviderClientOperationError> {
  return Effect.gen(function* () {
    let after: ProviderHistoryItemCursor | undefined;
    for (;;) {
      const next = yield* providerSync(() =>
        input.database.compactImportedProviderHistoryTurn(input.sessionId, turnId, after),
      );
      if (next === null) return;
      after = next;
      yield* Effect.yieldNow;
    }
  });
}

function maskedReply(message: ConversationMessage, redact: (text: string) => string): ConversationMessage {
  return message.author === "assistant" && message.text ? { ...message, text: redact(message.text) } : message;
}

type RoutineTurnAnswers = "none" | "answered" | "image" | "quiet" | "replied";

const TURN_PAGE_SIZE = 50;

function answerFlags() {
  let marker = false;
  let report = false;
  let filler = false;
  let similar = false;
  let similarFiller = false;
  return {
    add(item: ThreadItem) {
      if (item.type !== "agentMessage" || item.phase === "commentary" || !item.text || typeof item.text !== "string")
        return;
      if (isNoUpdateAnswer(item.text)) marker = true;
      else if (isRoutineNoUpdateLookalike(item.text)) {
        if (isFillerAnswer(item.text)) similarFiller = true;
        else similar = true;
      } else if (isFillerAnswer(item.text)) filler = true;
      else report = true;
    },
    summary(routinesOnly: boolean) {
      return {
        signaled: marker || similar || similarFiller,
        reported: report || (!routinesOnly && similar),
        filler: filler || (!routinesOnly && similarFiller),
      };
    },
  };
}

interface TurnAnswers {
  readonly routine: RoutineTurnAnswers;
  readonly teammateUpdatesOnly: boolean;
}

function routineTurnAnswers(
  input: ProviderHistoryImportInput,
  turnId: string,
): Effect.Effect<TurnAnswers, ProviderClientOperationError> {
  const followsUpOwnAnswer = (delivery: DeliveryContext["delivery"]) => input.followsUpOwnAnswer?.(delivery) === true;
  return Effect.gen(function* () {
    const answers = answerFlags();
    let foundDelivery = false;
    let requestsOnly = true;
    let routineOnly = true;
    let replied = true;
    let noUpdateCalled = false;
    let failureReported = false;
    let imageGenerated = false;
    let needsNoUpdate = false;
    let reportsTask = false;
    let eligibleOnly = true;
    let teammateUpdates = true;
    let prompts = 0;
    const turnAnswers = (routine: RoutineTurnAnswers): TurnAnswers => ({
      routine,
      teammateUpdatesOnly: teammateUpdates && prompts > 0,
    });
    const query = { sessionId: input.sessionId, turnId, afterIndex: -1, limit: TURN_PAGE_SIZE };
    for (;;) {
      const rows = yield* providerSync(() => input.database.stagedProviderHistoryItems(query));
      for (const { item } of rows) {
        if (item.type === "userMessage" && item.clientId?.startsWith(TOOL_VIEW_NOTE_ID_PREFIX)) continue;
        if (item.type === "userMessage" && typeof item.clientId === "string") {
          const delivery = input.findDelivery(item.clientId)?.delivery;
          prompts += 1;
          teammateUpdates &&= delivery !== undefined && teammateUpdate(delivery);
          const continuesQuietRun =
            delivery !== undefined &&
            input.quietTeammateThread === true &&
            input.continuesQuietRun?.(delivery) === true;
          const skippableTaskReport =
            delivery !== undefined &&
            input.quietTeammateThread === true &&
            input.skippableTaskReport?.(delivery.id) === true;
          if (continuesQuietRun || skippableTaskReport) needsNoUpdate = true;
          if (skippableTaskReport) reportsTask = true;
          const eligible =
            delivery !== undefined &&
            ((input.quietTeammateThread === true &&
              quietTeammateTurnDelivery(
                delivery,
                (request) => input.requestAnswered?.(request.id) === true,
                followsUpOwnAnswer,
              )) ||
              (delivery.sender.kind === "routine" && input.quietRoutineDelivery(delivery.id)) ||
              continuesQuietRun ||
              skippableTaskReport);
          if (!eligible) {
            eligibleOnly = false;
            if (!teammateUpdates) return turnAnswers("none");
            continue;
          }
          foundDelivery = true;
          requestsOnly &&= teammateRequest(delivery);
          routineOnly &&= delivery?.sender.kind === "routine";
          replied &&= delivery !== undefined && input.requestReplied?.(delivery.id) === true;
          if (delivery?.status === "completed" && delivery.error !== null) failureReported = true;
        }
        answers.add(item);
        if (generatedMediaKind(item)) imageGenerated = true;
        if (isNoUpdateToolCall(item)) noUpdateCalled = true;
      }
      const cursor = rows.at(-1)?.itemIndex;
      if (rows.length < query.limit || cursor === undefined || cursor <= query.afterIndex) break;
      query.afterIndex = cursor;
    }
    if (!eligibleOnly || !foundDelivery || (needsNoUpdate && !noUpdateCalled)) return turnAnswers("none");
    const { reported, filler, signaled } = answers.summary(routineOnly);
    if (failureReported || (reportsTask && (reported || filler))) return turnAnswers("answered");
    if (noUpdateCalled)
      return turnAnswers(imageGenerated ? "image" : requestsOnly && replied && filler ? "replied" : "quiet");
    if (requestsOnly)
      return turnAnswers(
        imageGenerated || reported || (filler && !replied) || storedTurnReport(input, turnId)
          ? "answered"
          : filler
            ? "replied"
            : "quiet",
      );
    return turnAnswers(signaled && !reported && !filler && !imageGenerated ? "quiet" : "answered");
  });
}

function withoutNoResponseRequested(message: ConversationMessage): ConversationMessage[] {
  return message.author === "assistant" && isTextAnswer(message) && isNoResponseRequestedAnswer(message.text)
    ? []
    : [message];
}

function storedTurnReport(input: ProviderHistoryImportInput, turnId: string): boolean {
  const row = input.database.connection
    .prepare(
      `SELECT 1 AS found FROM projection_thread_messages
       WHERE thread_id = ? AND turn_id = ? AND author = 'assistant'
         AND (item_type = 'question_prompt' OR json_array_length(message_json, '$.attachments') > 0)
       LIMIT 1`,
    )
    .get(input.publicThreadId, turnId);
  return row !== undefined;
}

function keptRoutineMessage(routine: Exclude<RoutineTurnAnswers, "none">, provider: AgentProviderId) {
  const narration = quietNarration(provider);
  return (message: ConversationMessage): ConversationMessage[] => {
    if (message.author !== "assistant") return [message];
    if (routine === "replied" && isTextAnswer(message) && isFillerAnswer(message.text)) return [];
    if (routine === "quiet" || routine === "replied") {
      return keptQuietAnswer(message) || narration(message)
        ? [{ ...message, itemType: ROUTINE_QUIET_ANSWER_ITEM_TYPE }]
        : [];
    }
    if (routine === "image") return isTextAnswer(message) ? [] : [message];
    return message.itemType === "commentary" || !isNoUpdateAnswer(message.text) ? [message] : [];
  };
}

function matchesStoredWelcome(input: ProviderHistoryImportInput, turnId: string, text: string): boolean {
  const row = input.database.connection
    .prepare(
      `SELECT message_json FROM projection_thread_messages
       WHERE thread_id = ? AND turn_id = ? AND author = 'user' AND item_type = ?
       LIMIT 1`,
    )
    .get(input.publicThreadId, turnId, AGENT_WELCOME_ITEM_TYPE);
  return decodeStoredMessageRow(row)?.text === text;
}

function storedPromptTurnId(
  database: ProviderHistoryImportDatabase,
  threadId: string,
  messageId: string,
): string | null {
  const row = databaseRow(
    database.connection
      .prepare(
        `SELECT turn_id FROM projection_thread_messages
         WHERE thread_id = ? AND message_id = ? AND author <> 'assistant' AND turn_id IS NOT NULL
         LIMIT 1`,
      )
      .get(threadId, messageId),
  );
  return row ? requiredStringColumn(row, "turn_id") : storedRunOriginTurnId(database, threadId, messageId);
}

function storedRunOriginTurnId(
  database: ProviderHistoryImportDatabase,
  threadId: string,
  messageId: string,
): string | null {
  const origins = runIdOrigins(messageId).slice(1);
  if (origins.length === 0) return null;
  const turnIds = database.connection
    .prepare(
      `SELECT DISTINCT turn_id FROM projection_thread_messages
       WHERE thread_id = ? AND message_id IN (${origins.map(() => "?").join(", ")})
         AND author <> 'assistant' AND turn_id IS NOT NULL
       LIMIT 2`,
    )
    .all(threadId, ...origins)
    .flatMap((row) => {
      const value = databaseRow(row);
      return value ? [requiredStringColumn(value, "turn_id")] : [];
    });
  return turnIds.length === 1 ? (turnIds[0] ?? null) : null;
}

function readStoredTurnMessages(
  database: ProviderHistoryImportDatabase,
  threadId: string,
  turnId: string,
  imported: readonly ConversationMessage[],
): ConversationMessage[] {
  const narrationLimit = imported.some(isClaudeReasoning) ? -1 : 1;
  const identityRows = database.connection
    .prepare(
      `SELECT message_id FROM projection_thread_messages
       WHERE thread_id = ? AND turn_id = ?
         AND substr(message_id, 1, ?) = ?
       LIMIT ?`,
    )
    .all(threadId, turnId, `${turnId}:narration:`.length, `${turnId}:narration:`, narrationLimit);
  const identityIds = identityRows.flatMap((row) => {
    const value = databaseRow(row);
    if (!value) return [];
    return [requiredStringColumn(value, "message_id")];
  });
  const ids = [
    ...new Set([
      `${turnId}:assistant`,
      `${turnId}:reasoning`,
      ...identityIds,
      ...imported.flatMap((message) => (message.id ? [message.id] : [])),
    ]),
  ];
  const placeholders = ids.map(() => "?").join(", ");
  const rows = database.connection
    .prepare(
      `SELECT message_json FROM projection_thread_messages
       WHERE thread_id = ? AND message_id IN (${placeholders})`,
    )
    .all(threadId, ...ids);
  const messages = new Map<string, ConversationMessage>();
  for (const row of rows) {
    const message = decodeStoredMessageRow(row);
    if (message) messages.set(message.id, message);
  }
  return [...messages.values()];
}

function decodeStoredMessageRow(row: unknown): ConversationMessage | null {
  if (!row || typeof row !== "object" || !("message_json" in row) || typeof row.message_json !== "string") return null;
  try {
    return decodeConversationMessageJson(row.message_json);
  } catch {
    return null;
  }
}
