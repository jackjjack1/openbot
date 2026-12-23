import { isDynamicRecord, isString } from "../runtime-values";
import { normalizeConversationUiBlock } from "../ui-blocks";
import { decodeTeamProtocolV2Json } from "./webrtc-framing";

export const TEAM_UI_BLOCK_ADMIN_ACTIONS_CAPABILITY = "ui-block-admin-actions-v1";

const MAXIMUM_DEPTH = 12;

type AdminActions = Map<string, readonly string[]>;

function blockKey(messageId: string, blockId: string): string {
  return `${messageId}\n${blockId}`;
}

function collect(value: unknown, into: AdminActions, depth: number): void {
  if (depth > MAXIMUM_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, into, depth + 1);
    return;
  }
  if (!isDynamicRecord(value)) return;
  if (isString(value.id) && value.uiBlock !== undefined) {
    const block = normalizeConversationUiBlock(value.uiBlock);
    if (block?.adminActionIds) into.set(blockKey(value.id, block.blockId), block.adminActionIds);
  }
  for (const child of Object.values(value)) collect(child, into, depth + 1);
}

function apply(value: unknown, adminActions: AdminActions, depth: number): void {
  if (depth > MAXIMUM_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) apply(item, adminActions, depth + 1);
    return;
  }
  if (!isDynamicRecord(value)) return;
  const block = value.uiBlock;
  if (isString(value.id) && isDynamicRecord(block) && isString(block.blockId)) {
    const actionIds = adminActions.get(blockKey(value.id, block.blockId));
    if (actionIds) Object.assign(block, { adminActionIds: [...actionIds] });
  }
  for (const child of Object.values(value)) apply(child, adminActions, depth + 1);
}

export function addUiBlockAdminActions(target: unknown, source: unknown): void {
  const adminActions: AdminActions = new Map();
  collect(source, adminActions, 0);
  if (adminActions.size > 0) apply(target, adminActions, 0);
}

export function withUiBlockAdminActions(encoded: string, source: unknown): string {
  const adminActions: AdminActions = new Map();
  collect(source, adminActions, 0);
  if (adminActions.size === 0) return encoded;
  const value = decodeTeamProtocolV2Json(JSON.parse(encoded));
  apply(value, adminActions, 0);
  return JSON.stringify(value);
}
