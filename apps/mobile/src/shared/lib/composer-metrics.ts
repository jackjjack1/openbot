import { isAndroid } from "@/shared/lib/platform";

export const COMPOSER_TOOLBAR_HEIGHT = 48;
export const COMPOSER_FIELD_VERTICAL_PADDING = 26;
const COMPOSER_REST_HEIGHT_LOSS = 8;
const COMPOSER_EDGE_GAP = 10;

export function restingComposerHeight(fontScale: number): number {
  return (
    Math.max(COMPOSER_TOOLBAR_HEIGHT, 22 * fontScale + COMPOSER_FIELD_VERTICAL_PADDING) - COMPOSER_REST_HEIGHT_LOSS
  );
}

export function composerBottomGap(bottomInset: number): number {
  return isAndroid ? bottomInset + COMPOSER_EDGE_GAP : Math.max(bottomInset, COMPOSER_EDGE_GAP);
}

export function composerKeyboardOffset(bottomInset: number): number {
  return composerBottomGap(bottomInset) - COMPOSER_EDGE_GAP;
}
