import type { appTranslation as AppTranslation } from "./app-catalogs";
import type { formatTranslation as FormatTranslation } from "./format-catalogs";
import type { TranslatedLocale } from "./locale";
import type { loadLocale as LoadLocale, localeLoaded as LocaleLoaded } from "./locale-loading";
import { messages as enFormat } from "./messages/en/format";
import { en } from "./messages/en/index";
import { source as enSource } from "./messages/en/source";
import type { sourceTranslation as SourceTranslation } from "./source-catalogs";

interface LocaleCatalogs {
  app: NonNullable<ReturnType<typeof AppTranslation>>;
  source: NonNullable<ReturnType<typeof SourceTranslation>>;
  format: NonNullable<ReturnType<typeof FormatTranslation>>;
}

type LoadableLocale = Exclude<TranslatedLocale, "en">;

async function loadCatalogs(
  app: Promise<LocaleCatalogs["app"]>,
  source: Promise<{ source: LocaleCatalogs["source"] }>,
  format: Promise<{ messages: LocaleCatalogs["format"] }>,
): Promise<LocaleCatalogs> {
  const [messages, strings, numbers] = await Promise.all([app, source, format]);
  return { app: messages, source: strings.source, format: numbers.messages };
}

const loaders: Record<LoadableLocale, () => Promise<LocaleCatalogs>> = {
  ar: () =>
    loadCatalogs(
      import("./messages/ar/index").then((m) => m.ar),
      import("./messages/ar/source"),
      import("./messages/ar/format"),
    ),
  de: () =>
    loadCatalogs(
      import("./messages/de/index").then((m) => m.de),
      import("./messages/de/source"),
      import("./messages/de/format"),
    ),
  es: () =>
    loadCatalogs(
      import("./messages/es/index").then((m) => m.es),
      import("./messages/es/source"),
      import("./messages/es/format"),
    ),
  fr: () =>
    loadCatalogs(
      import("./messages/fr/index").then((m) => m.fr),
      import("./messages/fr/source"),
      import("./messages/fr/format"),
    ),
  he: () =>
    loadCatalogs(
      import("./messages/he/index").then((m) => m.he),
      import("./messages/he/source"),
      import("./messages/he/format"),
    ),
  id: () =>
    loadCatalogs(
      import("./messages/id/index").then((m) => m.id),
      import("./messages/id/source"),
      import("./messages/id/format"),
    ),
  it: () =>
    loadCatalogs(
      import("./messages/it/index").then((m) => m.it),
      import("./messages/it/source"),
      import("./messages/it/format"),
    ),
  ja: () =>
    loadCatalogs(
      import("./messages/ja/index").then((m) => m.ja),
      import("./messages/ja/source"),
      import("./messages/ja/format"),
    ),
  ko: () =>
    loadCatalogs(
      import("./messages/ko/index").then((m) => m.ko),
      import("./messages/ko/source"),
      import("./messages/ko/format"),
    ),
  nl: () =>
    loadCatalogs(
      import("./messages/nl/index").then((m) => m.nl),
      import("./messages/nl/source"),
      import("./messages/nl/format"),
    ),
  pl: () =>
    loadCatalogs(
      import("./messages/pl/index").then((m) => m.pl),
      import("./messages/pl/source"),
      import("./messages/pl/format"),
    ),
  pt: () =>
    loadCatalogs(
      import("./messages/pt/index").then((m) => m.pt),
      import("./messages/pt/source"),
      import("./messages/pt/format"),
    ),
  ru: () =>
    loadCatalogs(
      import("./messages/ru/index").then((m) => m.ru),
      import("./messages/ru/source"),
      import("./messages/ru/format"),
    ),
  th: () =>
    loadCatalogs(
      import("./messages/th/index").then((m) => m.th),
      import("./messages/th/source"),
      import("./messages/th/format"),
    ),
  tr: () =>
    loadCatalogs(
      import("./messages/tr/index").then((m) => m.tr),
      import("./messages/tr/source"),
      import("./messages/tr/format"),
    ),
  zh: () =>
    loadCatalogs(
      import("./messages/zh/index").then((m) => m.zh),
      import("./messages/zh/source"),
      import("./messages/zh/format"),
    ),
  "zh-Hant": () =>
    loadCatalogs(
      import("./messages/zh-Hant/index").then((m) => m.zhHant),
      import("./messages/zh-Hant/source"),
      import("./messages/zh-Hant/format"),
    ),
};

const loaded = new Map<TranslatedLocale, LocaleCatalogs>([["en", { app: en, source: enSource, format: enFormat }]]);
const loading = new Map<LoadableLocale, Promise<void>>();

export const appTranslation: typeof AppTranslation = (locale) => loaded.get(locale)?.app;
export const sourceTranslation: typeof SourceTranslation = (locale) => loaded.get(locale)?.source;
export const formatTranslation: typeof FormatTranslation = (locale) => loaded.get(locale)?.format;
export const localeLoaded: typeof LocaleLoaded = (locale) => loaded.has(locale);

export const loadLocale: typeof LoadLocale = (locale) => {
  if (locale === "en" || loaded.has(locale)) return Promise.resolve();
  const pending = loading.get(locale);
  if (pending) return pending;
  const next = loaders[locale]().then(
    (catalogs) => {
      loaded.set(locale, catalogs);
      loading.delete(locale);
    },
    (error: unknown) => {
      loading.delete(locale);
      throw error;
    },
  );
  loading.set(locale, next);
  return next;
};
