import type { DatabaseSync } from "node:sqlite";
import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { databaseRow, objectValue, optionalStringColumn, requiredNumberColumn } from "../database/database-rows";
import { storagePlacement } from "../database/storage-usage-queries";

const PAGE_MILLISECONDS = 25;
const FILE_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

export type FileUse =
  | { kind: "message"; fileId: string; threadId: string; messageId: string; createdAt: string }
  | { kind: "channel"; fileId: string; createdAt: string; open: boolean }
  | { kind: "workflow"; fileId: string; runId: string | null; stepId: string | null; result: boolean };

interface FileSource {
  sql: string;
  read: (row: DynamicRecord) => FileUse[];
}

export type FileMarks = readonly number[];

export interface FileUsePage {
  uses: FileUse[];
  marks: FileMarks;
  ended: boolean;
}

export function isFileId(id: string): boolean {
  return id.match(FILE_ID)?.[0] === id;
}

function mentions(row: DynamicRecord, result: string | null = null): FileUse[] {
  const runId = optionalStringColumn(row, "run_id");
  const stepId = optionalStringColumn(row, "step_id");
  const ids = new Set((optionalStringColumn(row, "text") ?? "").match(FILE_ID) ?? []);
  return [...ids].map((fileId) => ({ kind: "workflow", fileId, runId, stepId, result: fileId === result }));
}

const SOURCES: readonly FileSource[] = [
  {
    sql: `SELECT rowid AS row_key, owner_kind, attachment_id, owner_id, created_at FROM projection_attachments
          WHERE rowid > ? ORDER BY rowid`,
    read: (row) => {
      const placement = row.owner_kind === "thread-message" ? storagePlacement(row) : null;
      if (!placement) return [];
      const { attachmentId: fileId, threadId, messageId, createdAt } = placement;
      return [{ kind: "message", fileId, threadId, messageId, createdAt }];
    },
  },
  {
    sql: `SELECT rowid AS row_key, thread_id, message_id, created_at, CASE
            WHEN instr(message_json, '"voiceRecording"') > 0 THEN json_extract(message_json, '$.voiceRecording.id')
          END AS file_id FROM projection_thread_messages WHERE rowid > ? ORDER BY rowid`,
    read: ({ file_id: fileId, thread_id: threadId, message_id: messageId, created_at: createdAt }) =>
      isString(fileId) && isString(threadId) && isString(messageId) && isString(createdAt)
        ? [{ kind: "message", fileId, threadId, messageId, createdAt }]
        : [],
  },
  {
    sql: `SELECT rowid AS row_key, CASE
            WHEN instr(message_json, '"attachments"') > 0 OR instr(message_json, '"voiceRecording"') > 0 THEN message_json
          END AS message_json FROM projection_channel_messages WHERE rowid > ? ORDER BY rowid`,
    read: (row) => {
      const text = optionalStringColumn(row, "message_json");
      const entry = text === null ? null : objectValue(JSON.parse(text));
      const message = entry && entry.deleted !== true ? entry.message : null;
      if (!isDynamicRecord(message)) return [];
      const createdAt = isString(message.createdAt) ? message.createdAt : "";
      const open = createdAt === "" || message.status === "streaming";
      const attachments = Array.isArray(message.attachments) ? message.attachments : [];
      return [...attachments, message.voiceRecording].flatMap((file) =>
        isDynamicRecord(file) && isString(file.id)
          ? [{ kind: "channel" as const, fileId: file.id, createdAt, open }]
          : [],
      );
    },
  },
  {
    sql: `SELECT rowid AS row_key, NULL AS run_id, NULL AS step_id, graph_json AS text
          FROM workflow_versions WHERE rowid > ? ORDER BY rowid`,
    read: (row) => mentions(row),
  },
  {
    sql: `SELECT rowid AS row_key, run_id, NULL AS step_id, graph_json || COALESCE(payload, '') AS text
          FROM workflow_runs WHERE rowid > ? ORDER BY rowid`,
    read: (row) => mentions(row),
  },
  {
    sql: `SELECT rowid AS row_key, run_id, step_id,
            CASE WHEN kind = 'image' AND status = 'done' THEN output END AS result,
            input || ' ' || COALESCE(output, '') || COALESCE(settings_json, '') || COALESCE(sources_json, '') AS text
          FROM workflow_steps WHERE rowid > ? ORDER BY rowid`,
    read: (row) => mentions(row, optionalStringColumn(row, "result")),
  },
  {
    sql: `SELECT rowid AS row_key, NULL AS run_id, NULL AS step_id, fields_json AS text
          FROM workflow_nodes WHERE rowid > ? ORDER BY rowid`,
    read: (row) => mentions(row),
  },
];

const NODES = SOURCES.length - 1;

export const FILE_USE_START: FileMarks = SOURCES.map(() => 0);

export function marksForRecheck(marks: FileMarks): FileMarks {
  return marks.map((mark, source) => (source === NODES ? 0 : mark));
}

export function fileUsePage(db: DatabaseSync, from: FileMarks, milliseconds = PAGE_MILLISECONDS): FileUsePage {
  const started = performance.now();
  const uses: FileUse[] = [];
  const marks = [...from];
  for (const [source, { sql, read }] of SOURCES.entries())
    for (const value of db.prepare(sql).iterate(marks[source] ?? 0)) {
      const row = databaseRow(value);
      if (!row) continue;
      uses.push(...read(row));
      marks[source] = requiredNumberColumn(row, "row_key");
      if (performance.now() - started >= milliseconds) return { uses, marks, ended: false };
    }
  return { uses, marks, ended: true };
}
