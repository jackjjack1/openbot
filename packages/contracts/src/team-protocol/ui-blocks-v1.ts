import { normalizeConversationUiBlock, type UiBlockState } from "../ui-blocks";
import { withBoundedConversationField } from "./conversation-field-budget";
import type { TeamProtocolV7BaseJsonValue } from "./v7-base";

export const TEAM_UI_BLOCKS_CAPABILITY = "ui-blocks-v1";

function v1State({ autoAnswer: _autoAnswer, ...state }: UiBlockState): UiBlockState {
  return state;
}

function encodeV1Block(value: unknown): string {
  const normalized = normalizeConversationUiBlock(value);
  if (!normalized) throw new Error("Invalid conversation UI block.");
  const {
    vault: _vault,
    apiKey: _apiKey,
    location: _location,
    health: _health,
    adminActionIds: _adminActionIds,
    ...v1Block
  } = normalized;
  return JSON.stringify({ ...v1Block, state: v1State(v1Block.state) });
}

export function withConversationUiBlocks(
  projected: TeamProtocolV7BaseJsonValue,
  source: unknown,
): TeamProtocolV7BaseJsonValue {
  return withBoundedConversationField(projected, source, "uiBlock", encodeV1Block);
}
