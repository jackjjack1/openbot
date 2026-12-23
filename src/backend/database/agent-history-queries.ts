import type { DatabaseSync } from "node:sqlite";
import { isAgentProviderRef } from "@openbot/contracts/agent-providers";
import { claudeAsideNotesWithLaterNote, isNarrationItemId } from "@openbot/contracts/conversation-narration";
import {
  AGENT_EXCHANGE_ITEM_TYPE,
  AGENT_WELCOME_ITEM_TYPE,
  CHANNEL_RESUME_ITEM_TYPE,
  CONTEXT_RESET_ITEM_TYPE,
  type ConversationTurnTrace,
  isConversationTurnTrace,
  NO_ANSWER_NOTICE_ITEM_TYPE,
  routineReportMessageId,
  TURN_FAILURE_NOTICE_ITEM_TYPE,
} from "@openbot/contracts/ipc";
import { ORDER_KEY_COLUMNS, ORDER_KEY_DESC } from "./conversation-queries";
import type { DatabaseCore } from "./database-core";
import {
  databaseRow,
  databaseRows,
  decodeConversationMessageJson,
  optionalNumberColumn,
  optionalStringColumn,
  requiredNumberColumn,
  requiredStringColumn,
} from "./database-rows";

const RESET_MEMO_THREADS = 4096;
const PROGRESS_NOTE_SCAN = 1_000;
const NOTE_CANDIDATE = `(item_type = 'commentary' AND author = 'assistant'
  AND (message_id GLOB '*:narration:*' OR message_id GLOB '*:assistant*' OR message_id GLOB '*:text:*'
    OR message_id GLOB 'msg_*')
  AND message_id NOT GLOB '*:silent' AND json_extract(message_json, '$.status') <> 'streaming'
  AND TRIM(json_extract(message_json, '$.text'), char(9, 10, 13, 32)) <> '')`;

interface ThreadReset {
  readonly sequence: number;
  readonly messageId: string | null;
}

export interface AgentHistorySelection {
  before?: string;
  messageId?: string;
  author?: string;
  outgoing?: boolean;
  notices?: boolean;
  acrossResets?: boolean;
  activeUserMessages?: boolean;
  excludeRoutineReports?: boolean;
  progressNotes?: boolean;
  limit: number;
}

export interface TurnProgressNote {
  readonly id: string;
  readonly text: string;
}

export class HistoryReferenceUnavailable extends Error {
  constructor() {
    super("History reference is unavailable. Read recent history again.");
  }
}

export class AgentHistoryQueries {
  readonly #core: DatabaseCore;
  readonly #lastResets = new WeakMap<DatabaseSync, Map<string, ThreadReset>>();

  constructor(core: DatabaseCore) {
    this.#core = core;
  }

  #resetMessageId(threadId: string, sequence: number | null): string | null {
    const previous = this.#lastResets.get(this.#core.connection)?.get(threadId);
    if (previous && sequence === previous.sequence) return previous.messageId;
    const reset = databaseRow(
      this.#core
        .statement(
          `SELECT message_id FROM projection_thread_messages
       WHERE thread_id = ? AND item_type = ? AND author = 'system'
       AND json_extract(message_json, '$.source') = 'system' AND json_extract(message_json, '$.status') = 'completed'
       ORDER BY ${ORDER_KEY_DESC} LIMIT 1`,
        )
        .get(threadId, CONTEXT_RESET_ITEM_TYPE),
    );
    const resetMessageId = reset ? requiredStringColumn(reset, "message_id") : null;
    if (sequence !== null) this.#rememberReset(threadId, { sequence, messageId: resetMessageId });
    return resetMessageId;
  }

  #rememberReset(threadId: string, reset: ThreadReset): void {
    const connection = this.#core.connection;
    const resets = this.#lastResets.get(connection) ?? new Map<string, ThreadReset>();
    if (resets.size >= RESET_MEMO_THREADS) resets.clear();
    resets.set(threadId, reset);
    this.#lastResets.set(connection, resets);
  }

  read(agentId: string, threadId: string, selection: AgentHistorySelection) {
    const owner = databaseRow(
      this.#core
        .statement(
          `SELECT (SELECT MAX(sequence) FROM sync_message_changes WHERE scope = 'thread' AND owner_id = ?) AS sequence,
         active_turn_id FROM projection_threads WHERE thread_id = ? AND agent_id = ?`,
        )
        .get(threadId, threadId, agentId),
    );
    if (!owner) throw new Error("History is unavailable in this conversation.");
    const resetMessageId = this.#resetMessageId(
      threadId,
      this.#core.connection.isTransaction ? null : optionalNumberColumn(owner, "sequence"),
    );
    const cte = `WITH visible AS (
      SELECT ${ORDER_KEY_COLUMNS}, author, item_type, message_json
      FROM projection_thread_messages WHERE thread_id = ?
    ), boundary AS (
      SELECT ${ORDER_KEY_COLUMNS} FROM visible WHERE message_id = ?
    ), allowed AS (
      SELECT * FROM visible WHERE ? OR NOT EXISTS (SELECT 1 FROM boundary)
      OR (${ORDER_KEY_COLUMNS}) > (SELECT ${ORDER_KEY_COLUMNS} FROM boundary)
    )`;
    const bindings = [threadId, resetMessageId, selection.acrossResets ? 1 : 0];
    const anchorId = selection.messageId ?? selection.before;
    const anchor = anchorId
      ? (databaseRow(
          this.#core.statement(`${cte} SELECT message_id FROM allowed WHERE message_id = ?`).get(...bindings, anchorId),
        ) ??
        databaseRow(
          this.#core
            .statement(
              `${cte} SELECT message_id FROM allowed WHERE json_extract(message_json, '$.exchange.messageId') = ?
              ORDER BY ${ORDER_KEY_DESC} LIMIT 1`,
            )
            .get(...bindings, anchorId),
        ))
      : null;
    if (anchorId && !anchor) throw new HistoryReferenceUnavailable();
    const anchorMessageId = anchor ? requiredStringColumn(anchor, "message_id") : null;
    const messageId = selection.messageId === undefined ? null : anchorMessageId;
    const before = selection.before === undefined ? null : anchorMessageId;
    const keptBindings = [
      selection.outgoing ? 1 : 0,
      selection.notices ? 1 : 0,
      selection.activeUserMessages ? 1 : 0,
      selection.author ?? null,
      selection.author ?? null,
    ];
    const kept = `((author IN ('user', 'assistant', 'agent') OR (? AND author = 'system'
          AND item_type = '${AGENT_EXCHANGE_ITEM_TYPE}' AND json_extract(message_json, '$.exchange.direction') = 'outgoing')
          OR (? AND author = 'system' AND item_type IN ('${NO_ANSWER_NOTICE_ITEM_TYPE}', '${TURN_FAILURE_NOTICE_ITEM_TYPE}')))
        AND COALESCE(item_type, '') NOT IN ('commentary', '${AGENT_WELCOME_ITEM_TYPE}', '${CHANNEL_RESUME_ITEM_TYPE}')
        AND (COALESCE(json_extract(message_json, '$.delivery.status'), 'completed') IN ('completed', 'failed', 'interrupted')
          OR (? AND author = 'user' AND json_extract(message_json, '$.source') = 'user'
            AND json_extract(message_json, '$.delivery.status') IN ('starting', 'running')))
        AND (? IS NULL OR author = ?)
        ${selection.excludeRoutineReports ? `AND message_id NOT GLOB '${routineReportMessageId("*")}'` : ""})`;
    const rowOrder = (comparison: "<" | ">=") =>
      `AND (${ORDER_KEY_COLUMNS}) ${comparison} (SELECT ${ORDER_KEY_COLUMNS} FROM allowed WHERE message_id = ?)`;
    const range = `${messageId ? "AND message_id = ?" : ""} ${before ? rowOrder("<") : ""}`;
    const rangeBindings = [...(messageId ? [messageId] : []), ...(before ? [before] : [])];
    const activeTurnId = optionalStringColumn(owner, "active_turn_id");
    const oldest =
      selection.progressNotes && !messageId
        ? databaseRow(
            this.#core
              .statement(
                `${cte} SELECT message_id FROM allowed WHERE ${kept} ${range} ORDER BY ${ORDER_KEY_DESC} LIMIT 1 OFFSET ?`,
              )
              .get(...bindings, ...keptBindings, ...rangeBindings, selection.limit - 1),
          )
        : null;
    const limit = selection.limit + (selection.progressNotes ? PROGRESS_NOTE_SCAN : 0);
    const rows = databaseRows(
      this.#core
        .statement(`${cte}
      SELECT message_id, message_json, item_type,
        COALESCE((${ORDER_KEY_COLUMNS}) < (SELECT ${ORDER_KEY_COLUMNS} FROM boundary), 0) AS before_reset,
        (SELECT provider_session_id FROM projection_turns WHERE thread_id = ? AND turn_id = json_extract(allowed.message_json, '$.turnId')) AS provider_session_id
      FROM allowed WHERE (${kept} ${selection.progressNotes ? `OR (${NOTE_CANDIDATE} AND json_extract(message_json, '$.turnId') IS NOT ?)` : ""})
        ${range} ${oldest ? rowOrder(">=") : ""}
      ORDER BY ${ORDER_KEY_DESC} LIMIT ?`)
        .all(
          ...bindings,
          threadId,
          ...keptBindings,
          ...(selection.progressNotes ? [activeTurnId] : []),
          ...rangeBindings,
          ...(oldest ? [requiredStringColumn(oldest, "message_id")] : []),
          limit,
        ),
    );
    const turnNotes = new Map<string, ReadonlySet<string>>();
    const isShownNote = (messageId: string, turnId: string | undefined): boolean => {
      if (turnId === undefined) return false;
      const ids = turnNotes.get(turnId) ?? new Set(this.turnProgressNotes(threadId, turnId).map((note) => note.id));
      turnNotes.set(turnId, ids);
      return ids.has(messageId);
    };
    const last = selection.progressNotes && rows.length === limit ? rows.at(-1) : undefined;
    return {
      resetMessageId,
      notesCutAt: last ? requiredStringColumn(last, "message_id") : null,
      messages: rows.flatMap((row) => {
        const message = decodeConversationMessageJson(requiredStringColumn(row, "message_json"));
        const progressNote = optionalStringColumn(row, "item_type") === "commentary";
        if (progressNote && !isShownNote(message.id, message.turnId)) return [];
        return [
          {
            message,
            providerSessionId: optionalStringColumn(row, "provider_session_id"),
            beforeReset: requiredNumberColumn(row, "before_reset") === 1,
            progressNote,
          },
        ];
      }),
    };
  }

  turnProgressNotes(threadId: string, turnId: string): TurnProgressNote[] {
    const turn = databaseRow(
      this.#core
        .statement(
          `SELECT thread.active_turn_id, (SELECT session.provider FROM projection_turns AS turn
            JOIN projection_provider_sessions AS session ON session.id = turn.provider_session_id
            WHERE turn.turn_id = ?) AS provider
          FROM projection_threads AS thread WHERE thread.thread_id = ?`,
        )
        .get(turnId, threadId),
    );
    if (!turn || optionalStringColumn(turn, "active_turn_id") === turnId) return [];
    const session = optionalStringColumn(turn, "provider");
    const provider = isAgentProviderRef(session) ? session : "codex";
    const notes = databaseRows(
      this.#core
        .statement(
          `SELECT message_id, json_extract(message_json, '$.text') AS text
          FROM projection_thread_messages INDEXED BY thread_messages_turn
          WHERE thread_id = ? AND turn_id = ? AND ${NOTE_CANDIDATE} ORDER BY created_at, ordinal, message_id`,
        )
        .all(threadId, turnId),
    ).map((row) => ({ id: requiredStringColumn(row, "message_id"), text: requiredStringColumn(row, "text") }));
    const asides = claudeAsideNotesWithLaterNote(notes.map((note) => note.id));
    return notes.filter((note) => isNarrationItemId(note.id, provider) || asides.has(note.id));
  }

  turnTrace(threadId: string, turnId: string): ConversationTurnTrace | null {
    const row = databaseRow(
      this.#core
        .statement(
          `SELECT json_extract(message_json, '$.trace') AS trace FROM projection_thread_messages
          WHERE thread_id = ? AND turn_id = ? AND json_type(message_json, '$.trace') = 'object' LIMIT 1`,
        )
        .get(threadId, turnId),
    );
    const text = row ? optionalStringColumn(row, "trace") : null;
    if (!text) return null;
    const trace = JSON.parse(text);
    return isConversationTurnTrace(trace) ? trace : null;
  }
}
