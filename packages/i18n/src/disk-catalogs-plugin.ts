import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "vite";
import type { CatalogKind } from "./catalog-files";
import type * as EveryLanguage from "./every-language";
import { TRANSLATED_LOCALES, type TranslatedLocale } from "./locale";

const I18N_SOURCE = fileURLToPath(new URL("./", import.meta.url)).replaceAll("\\", "/");
const CATALOG_MODULES = new Set(["./app-catalogs", "./source-catalogs", "./format-catalogs", "./mobile-catalogs"]);
const CATALOG_FILES_MODULE = `${I18N_SOURCE}catalog-files.ts`;
const SETTING_NAMES_MODULE = `${I18N_SOURCE}setting-name-table.ts`;

async function readCatalogs() {
  const built = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "esnext",
      lib: { entry: `${I18N_SOURCE}every-language.ts`, formats: ["es"], fileName: "languages" },
    },
  });
  const [chunk] = [built].flat().flatMap((result) => ("output" in result ? result.output : []));
  if (chunk?.type !== "chunk") throw new Error("The language catalogs did not build.");
  const code = Buffer.from(chunk.code).toString("base64");
  const languages: typeof EveryLanguage = await import(`data:text/javascript;base64,${code}`);
  const catalogs: Readonly<Record<CatalogKind, (locale: TranslatedLocale) => object | undefined>> = {
    app: languages.appTranslation,
    source: languages.sourceTranslation,
    format: languages.formatTranslation,
    mobile: languages.mobileCatalog,
  };
  return { catalogs, settingNameTable: languages.settingNameTable, dependencies: chunk.moduleIds.filter(isAbsolute) };
}

export function languageCatalogsOnDisk(): Plugin {
  let reading: ReturnType<typeof readCatalogs> | undefined;
  const catalogs = () => {
    reading ??= readCatalogs();
    return reading;
  };
  return {
    name: "openbot-language-catalogs-on-disk",
    enforce: "pre",
    buildStart() {
      reading = undefined;
    },
    resolveFileUrl: ({ fileName, relativePath }) =>
      fileName.startsWith("languages/") ? `new URL(${JSON.stringify(relativePath)}, import.meta.url).href` : null,
    resolveId(source, importer) {
      if (!importer || !CATALOG_MODULES.has(source)) return null;
      if (!importer.replaceAll("\\", "/").startsWith(I18N_SOURCE)) return null;
      return `${I18N_SOURCE}disk-catalogs.ts`;
    },
    async load(id) {
      const module = id.replaceAll("\\", "/");
      if (module === SETTING_NAMES_MODULE) {
        const { settingNameTable, dependencies } = await catalogs();
        for (const file of dependencies) this.addWatchFile(file);
        return `export const settingNameTable = ${JSON.stringify(settingNameTable)};`;
      }
      if (module !== CATALOG_FILES_MODULE) return null;
      const { catalogs: byKind, dependencies } = await catalogs();
      for (const file of dependencies) this.addWatchFile(file);
      const files = Object.entries(byKind).flatMap(([kind, catalogOf]) =>
        TRANSLATED_LOCALES.filter((locale) => locale !== "en").map((locale) => {
          const catalog = catalogOf(locale);
          if (!catalog) throw new Error(`The ${kind} catalog of ${locale} is missing.`);
          const reference = this.emitFile({
            type: "asset",
            fileName: `languages/${kind}-${locale}.json`,
            source: JSON.stringify(catalog),
          });
          return `${JSON.stringify(`${kind}/${locale}`)}: import.meta.ROLLUP_FILE_URL_${reference}`;
        }),
      );
      return `export const catalogFiles = {\n${files.join(",\n")}\n};`;
    },
  };
}
