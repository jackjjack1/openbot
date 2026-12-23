import { joinEmailQuote, splitEmailQuote } from "@openbot/contracts/email-quote";
import { type EmailTemplateLibrary, isEmailAddress } from "@openbot/contracts/ipc";

export function addressList(text: string): string[] {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function withRecipients(typed: readonly string[], added: readonly string[]): string[] {
  const seen = new Set(typed.map((address) => address.toLowerCase()));
  return [...typed, ...added.filter((address) => !seen.has(address.toLowerCase()))];
}

export function isAddressList(text: string): boolean {
  const parts = addressList(text);
  return parts.length > 0 && parts.every((part) => isEmailAddress(part));
}

export function validAddresses(list: readonly string[]): string[] {
  return list.filter((part) => isEmailAddress(part));
}

export function recipientCount(lists: readonly (readonly string[])[]): number {
  return new Set(lists.flat().map((address) => address.trim().toLowerCase())).size;
}

export function defaultSignatureId(library: EmailTemplateLibrary, accountId: string): string | null {
  const id = library.defaults.find((entry) => entry.accountId === accountId)?.signatureId ?? null;
  return library.signatures.some((signature) => signature.id === id) ? id : null;
}

export function signatureText(library: EmailTemplateLibrary, id: string | null): string {
  return library.signatures.find((signature) => signature.id === id)?.text ?? "";
}

export function withSignature(text: string, signature: string): string {
  const trimmed = signature.trim();
  return trimmed === "" ? text : `${text}\n\n-- \n${trimmed}`;
}

export function endsWithSignature(text: string, signature: string): boolean {
  return signature.trim() !== "" && splitEmailQuote(text).own.endsWith(withSignature("", signature));
}

function signatureTail(text: string, signature: string): string {
  const { quote } = splitEmailQuote(text);
  return endsWithSignature(text, signature) ? `${withSignature("", signature)}${quote}` : quote;
}

export function withoutSignature(text: string, signature: string): string {
  return text.slice(0, text.length - signatureTail(text, signature).length);
}

export function replacedBody(text: string, signature: string, body: string): string {
  const signed = endsWithSignature(text, signature) ? withSignature(body, signature) : body;
  return joinEmailQuote(signed, splitEmailQuote(text).quote);
}

export function resignedText(text: string, before: string, after: string, blank: boolean): string | null {
  if (before.trim() === "") return blank ? withSignature(text, after) : null;
  if (!endsWithSignature(text, before)) return null;
  return joinEmailQuote(withSignature(withoutSignature(text, before), after), splitEmailQuote(text).quote);
}

export function replacedSignature(text: string, signature: string): string {
  return joinEmailQuote(withSignature(bodyBeforeSignature(text).trimEnd(), signature), splitEmailQuote(text).quote);
}

const SIGNATURE_LINE = /^--[ \t]*$/u;

export function bodyBeforeSignature(text: string): string {
  const { own } = splitEmailQuote(text);
  const lines = own.split("\n");
  const delimiter = lines.findLastIndex((line) => SIGNATURE_LINE.test(line));
  return delimiter === -1 ? own : lines.slice(0, delimiter).join("\n");
}

export function joinDictation(base: string, spoken: string): string {
  if (!spoken) return base;
  if (!base.trim()) return spoken;
  return /\s$/u.test(base) ? `${base}${spoken}` : `${base} ${spoken}`;
}
