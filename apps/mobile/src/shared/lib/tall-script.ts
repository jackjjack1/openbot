import type { TextStyle } from "react-native";
import { isIOS } from "@/shared/lib/platform";

const TALL_SCRIPT = /[\p{Script=Khmer}\p{Script=Myanmar}]/u;
const COMPLEX_SCRIPT =
  /[\p{Script=Arabic}\p{Script=Bengali}\p{Script=Devanagari}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Oriya}\p{Script=Sinhala}\p{Script=Tamil}\p{Script=Telugu}]/u;

export function hasTallScript(...texts: ReadonlyArray<string | null | undefined>): boolean {
  return isIOS && texts.some((text) => text != null && TALL_SCRIPT.test(text));
}

export function hasComplexScript(text: string): boolean {
  return isIOS && COMPLEX_SCRIPT.test(text);
}

export function withoutLineHeight({ lineHeight: _lineHeight, ...style }: TextStyle): TextStyle {
  return style;
}

export function fitTallScript(style: TextStyle, ...texts: ReadonlyArray<string | null | undefined>): TextStyle {
  return hasTallScript(...texts) ? withoutLineHeight(style) : style;
}
