import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { appTranslation as AppTranslation } from "./app-catalogs";
import { type CatalogKind, catalogFiles } from "./catalog-files";
import type { formatTranslation as FormatTranslation } from "./format-catalogs";
import type { TranslatedLocale } from "./locale";
import { messages as enFormat } from "./messages/en/format";
import { en } from "./messages/en/index";
import { enMobile } from "./messages/en/mobile";
import { source as enSource } from "./messages/en/source";
import type { mobileCatalog as MobileCatalog } from "./mobile-catalogs";
import type { sourceTranslation as SourceTranslation } from "./source-catalogs";

function catalogReader<Catalog extends object>(kind: CatalogKind, english: Catalog) {
  const read = new Map<TranslatedLocale, WeakRef<Catalog>>();
  return (locale: TranslatedLocale): Catalog | undefined => {
    if (locale === "en") return english;
    const known = read.get(locale)?.deref();
    if (known) return known;
    const file = catalogFiles[`${kind}/${locale}`];
    if (!file) return undefined;
    try {
      const catalog: Catalog = JSON.parse(readFileSync(fileURLToPath(file), "utf8"));
      read.set(locale, new WeakRef(catalog));
      return catalog;
    } catch {
      return undefined;
    }
  };
}

const mobile = catalogReader<ReturnType<typeof MobileCatalog>>("mobile", enMobile);

export const appTranslation: typeof AppTranslation = catalogReader<NonNullable<ReturnType<typeof AppTranslation>>>(
  "app",
  en,
);
export const sourceTranslation: typeof SourceTranslation = catalogReader<
  NonNullable<ReturnType<typeof SourceTranslation>>
>("source", enSource);
export const formatTranslation: typeof FormatTranslation = catalogReader<
  NonNullable<ReturnType<typeof FormatTranslation>>
>("format", enFormat);
export const mobileCatalog: typeof MobileCatalog = (locale) => mobile(locale) ?? enMobile;
