type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

type PluralRule = (count: number) => PluralCategory;

const english: PluralRule = (count) => (count === 1 ? "one" : "other");

const invariant: PluralRule = () => "other";

function romancePlural(value: number, portuguese = false): PluralCategory {
  const magnitude = Math.abs(value);
  if (portuguese ? magnitude < 2 : magnitude === 1) return "one";
  return magnitude > 0 && magnitude % 1_000_000 === 0 ? "many" : "other";
}

function slavicPlural(value: number, russian = false): PluralCategory {
  if (!Number.isInteger(value)) return "other";
  const n = Math.abs(value);
  const unit = n % 10;
  if (n === 1) return "one";
  if (Math.trunc(n / 10) % 10 === 1) return "many";
  if (russian && unit === 1) return "one";
  return [2, 3, 4].includes(unit) ? "few" : "many";
}

const BUILT_IN_RULES: Readonly<Record<string, PluralRule>> = {
  en: english,
  ar: (count) => {
    const absolute = Math.abs(count);
    if (!Number.isInteger(absolute)) return "other";
    if (absolute === 0) return "zero";
    if (absolute === 1) return "one";
    if (absolute === 2) return "two";
    const lastTwo = absolute % 100;
    if (lastTwo >= 3 && lastTwo <= 10) return "few";
    if (lastTwo >= 11) return "many";
    return "other";
  },
  de: (count) => (Math.abs(count) === 1 ? "one" : "other"),
  es: romancePlural,
  fr: (count) => (count >= 0 && count < 2 ? "one" : "other"),
  he: (count) => {
    const absolute = Math.abs(count);
    if (absolute === 1 || (absolute > 0 && absolute < 1)) return "one";
    return absolute === 2 ? "two" : "other";
  },
  id: invariant,
  it: romancePlural,
  ja: invariant,
  ko: invariant,
  th: invariant,
  nl: (count) => (Math.abs(count) === 1 ? "one" : "other"),
  pl: slavicPlural,
  pt: (value) => romancePlural(value, true),
  ru: (value) => slavicPlural(value, true),
  tr: english,
  zh: invariant,
};

const rulesByLocale = new Map<string, Intl.PluralRules>();

function intlRules(locale: string): Intl.PluralRules | undefined {
  if (typeof Intl === "undefined" || typeof Intl.PluralRules !== "function") return undefined;
  const cached = rulesByLocale.get(locale);
  if (cached) return cached;
  let rules: Intl.PluralRules;
  try {
    rules = new Intl.PluralRules(locale);
  } catch {
    rules = new Intl.PluralRules("en");
  }
  rulesByLocale.set(locale, rules);
  return rules;
}

export function pluralCategory(locale: string, count: number): PluralCategory {
  const rules = intlRules(locale);
  if (rules) return rules.select(count);
  const language = locale.split("-")[0]?.toLowerCase() ?? "";
  return (BUILT_IN_RULES[language] ?? english)(count);
}
