import { leadingMarks, nameMarks } from "./meet-greeting";

const word = /[\p{L}\p{M}\p{N}'’]+/gu;
const greetedEnd = new RegExp(`^(?:[\\s${nameMarks}]|$)`, "u");
const spokenEnd = new RegExp(`^\\s*(?:[${nameMarks}]|$)`, "u");
const letterVariants: Record<string, string> = { ł: "l", ø: "o", ß: "ss" };

function fold(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/gu, "")
    .toLowerCase()
    .replace(/[łøß]/gu, (letter) => letterVariants[letter] ?? letter);
}

function words(value: string) {
  return (value.match(word) ?? []).map(fold).filter(Boolean);
}

function soundOf(value: string) {
  return value
    .replace(/ph/gu, "f")
    .replace(/th(?=[aeiou])/gu, "t")
    .replace(/x/gu, "ks")
    .replace(/(?<=[aeiou])s(?=[aeiou])/gu, "z")
    .replace(/ch(?=[rl])|ck|c(?![eiyh])|q/gu, "k")
    .replace(/(?<=[aeiouy])h(?![aeiouy])/gu, "")
    .replace(/y|(?<=[aeiou])j(?=.)|j(?=a$)/gu, "i")
    .replace(/([b-df-hj-np-tv-z])\1+|^(a)a/gu, "$1$2")
    .replace(/[ae]i(?=[^aeiou][aeiou])/gu, "a")
    .replace(/(?<=..)(?:ie|ei)$/u, "i");
}

function belongsToParticipant(heard: string, name: string, participants: Iterable<string>) {
  const own = fold(name).trim();
  for (const participant of participants) {
    const label = participant.replace(/\s*\(You\)$/iu, "");
    if (fold(label).trim() === own) continue;
    const parts = words(label);
    if (parts.includes(heard) || parts.join("") === heard) return true;
  }
  return false;
}

export function afterSpokenName(request: string, name: string, greeted: boolean, participants: Iterable<string>) {
  const parts = words(name);
  const expected = parts.join("");
  if (expected.length < 3) return;
  const boundary = greeted ? greetedEnd : spokenEnd;
  let heard = "";
  let end = 0;
  for (const match of [...request.matchAll(word)].slice(0, parts.length)) {
    if (!/^[\s·-]*$/u.test(request.slice(end, match.index))) return;
    heard += fold(match[0]);
    end = match.index + match[0].length;
    const tail = request.slice(end);
    if (heard.length < 3 || !boundary.test(tail) || soundOf(heard) !== soundOf(expected)) continue;
    if (belongsToParticipant(heard, name, participants)) return;
    return tail.replace(leadingMarks, "");
  }
}
