import { isFixedSourceText, matchingSourceKeys, type SourceMessages, sourceText } from "@openbot/i18n/source";

const PROXY_TEXTS_WITH_A_NAME: ReadonlyMap<
  string,
  Extract<keyof SourceMessages, "error.team.browserProfileProxyFailed" | "error.backend.browserProxyComputerOffline">
> = new Map([
  ["error.backend.browserProxyUnreachable", "error.team.browserProfileProxyFailed"],
  ["error.backend.browserProxySignInRefused", "error.team.browserProfileProxyFailed"],
  ["error.backend.browserProxyMemberComputerOffline", "error.backend.browserProxyComputerOffline"],
]);

export function browserPageRefusalText(message: string): string {
  if (isFixedSourceText(message)) return message;
  const proxyText = matchingSourceKeys(message).flatMap((key) => PROXY_TEXTS_WITH_A_NAME.get(key) ?? [])[0];
  return sourceText(proxyText ?? "error.team.browserPageNotOpened");
}
