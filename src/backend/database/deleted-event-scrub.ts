import type { DatabaseSync } from "node:sqlite";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { scrubbedChannelEvent } from "../channel-store";
import type { DatabaseCore } from "./database-core";
import { databaseRow, databaseRows, objectValue, requiredNumberColumn, requiredStringColumn } from "./database-rows";
import { deletedThreadMessageIds, scrubbedPayload } from "./deleted-thread-messages";
import { withTransaction } from "./sqlite-transaction";

const BATCH_MILLISECONDS = 25;
const BATCH_EVENTS = 256;

export interface DeletedEventCursor {
  scope: "thread" | "channel";
  ownerId: string;
  deletedIds?: ReadonlySet<string>;
  after?: number;
  through?: number;
}

export function scrubDeletedEventBatch(core: DatabaseCore, cursor: DeletedEventCursor): DeletedEventCursor | null {
  const db = core.connection;
  const started = performance.now();
  const deletedIds =
    cursor.deletedIds ??
    (cursor.scope === "thread"
      ? deletedThreadMessageIds(db, cursor.ownerId)
      : deletedChannelMessageIds(db, cursor.ownerId));
  if (deletedIds.size === 0) return null;
  const through = cursor.through ?? lastSequence(db, cursor);
  let after = cursor.after ?? 0;
  let events = 0;
  let ended = true;
  const updates: Array<{ sequence: number; payload: string }> = [];
  for (const value of db
    .prepare(
      `SELECT sequence, event_type, payload_json FROM orchestration_events
       WHERE aggregate_type = ? AND aggregate_id = ? AND sequence > ? AND sequence <= ? ORDER BY sequence`,
    )
    .iterate(cursor.scope, cursor.ownerId, after, through)) {
    if (events >= BATCH_EVENTS || (events > 0 && performance.now() - started >= BATCH_MILLISECONDS)) {
      ended = false;
      break;
    }
    events += 1;
    const row = databaseRow(value);
    if (!row) continue;
    after = requiredNumberColumn(row, "sequence");
    const payload = objectValue(JSON.parse(requiredStringColumn(row, "payload_json")));
    if (!payload) continue;
    const scrubbed =
      cursor.scope === "thread"
        ? scrubbedPayload(payload, (item) => isDynamicRecord(item) && isString(item.id) && deletedIds.has(item.id))
        : scrubbedChannelEvent(payload, deletedIds);
    if (scrubbed) updates.push({ sequence: after, payload: JSON.stringify(scrubbed) });
  }
  if (updates.length > 0)
    withTransaction(db, () => {
      const update = db.prepare("UPDATE orchestration_events SET payload_json = ? WHERE sequence = ?");
      for (const { sequence, payload } of updates) update.run(payload, sequence);
    });
  return ended ? null : { ...cursor, deletedIds, after, through };
}

function deletedChannelMessageIds(db: DatabaseSync, channelId: string): Set<string> {
  return new Set(
    databaseRows(
      db
        .prepare(
          `SELECT message_id FROM projection_channel_messages
           WHERE channel_id = ? AND instr(message_json, '"deleted"') > 0 AND json_extract(message_json, '$.deleted') = 1`,
        )
        .all(channelId),
    ).map((row) => requiredStringColumn(row, "message_id")),
  );
}

function lastSequence(db: DatabaseSync, cursor: DeletedEventCursor): number {
  const row = databaseRow(
    db
      .prepare("SELECT max(sequence) AS last FROM orchestration_events WHERE aggregate_type = ? AND aggregate_id = ?")
      .get(cursor.scope, cursor.ownerId),
  );
  return typeof row?.last === "number" ? row.last : 0;
}
