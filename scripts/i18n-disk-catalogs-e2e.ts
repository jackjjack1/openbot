import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { build } from "vite";
import { languageCatalogsOnDisk } from "../packages/i18n/src/disk-catalogs-plugin";
import { TRANSLATED_LOCALES } from "../packages/i18n/src/locale";
import { withoutElectronRuntimeFlags } from "./electron-spawn-env";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build/i18n-disk-catalogs-e2e");
const SOURCE = join(ROOT, "packages/i18n/src");
const MINIMUM_SAVED_MB = 40;

const FIXTURE = `
import { app } from "electron";
import { createHash } from "node:crypto";
import * as languages from ${JSON.stringify(join(SOURCE, "every-language.ts"))};
import { translateFor } from ${JSON.stringify(join(SOURCE, "index.ts"))};
import { mobileTranslateFor } from ${JSON.stringify(join(SOURCE, "mobile.ts"))};
import { TRANSLATED_LOCALES } from ${JSON.stringify(join(SOURCE, "locale.ts"))};
const digest = (catalog) => createHash("sha256").update(JSON.stringify(Object.entries(catalog).sort(([a], [b]) => (a < b ? -1 : 1)), (key, value) => {
  if (typeof value === "function") throw new Error("A message is a function: " + key);
  return value;
})).digest("hex");
app.setPath("userData", process.env.FIXTURE_USER_DATA);
app.dock?.hide();
app.whenReady().then(async () => {
  const de = translateFor("de");
  const used = [de("followUps.title"), mobileTranslateFor("de")("tab.settings" in languages.mobileCatalog("en") ? "tab.settings" : Object.keys(languages.mobileCatalog("en"))[0])];
  await new Promise((done) => setTimeout(done, 3000));
  globalThis.gc?.();
  const privateMb = Math.round((await process.getProcessMemoryInfo()).private / 1024);
  const digests = {};
  const started = performance.now();
  for (const locale of TRANSLATED_LOCALES)
    for (const [kind, read] of [["app", languages.appTranslation], ["source", languages.sourceTranslation], ["format", languages.formatTranslation], ["mobile", languages.mobileCatalog]])
      digests[kind + "/" + locale] = digest(read(locale) ?? {});
  const readAllMs = Math.round(performance.now() - started);
  console.log("RESULT " + JSON.stringify({ url: import.meta.url, used, privateMb, readAllMs, digests, names: digest(languages.settingNameTable) }));
  app.exit(0);
});
`;

interface FixtureResult {
  url: string;
  used: string[];
  privateMb: number;
  readAllMs: number;
  digests: Record<string, string>;
  names: string;
}

const temporary = await mkdtemp(join(tmpdir(), "openbot-język-"));

async function runFixture(name: "disk" | "bundled") {
  const app = join(temporary, name);
  const entry = join(temporary, `${name}.js`);
  await writeFile(entry, FIXTURE);
  await build({
    configFile: false,
    logLevel: "error",
    plugins: name === "disk" ? [languageCatalogsOnDisk()] : [],
    build: {
      outDir: join(app, "out"),
      minify: false,
      target: "esnext",
      rolldownOptions: {
        input: { index: entry },
        external: [/^node:/, "electron"],
        output: { format: "es", entryFileNames: "[name].js", chunkFileNames: "chunks/[name]-[hash].js" },
      },
      ssr: true,
      emitAssets: true,
    },
  });
  await writeFile(join(app, "package.json"), JSON.stringify({ name, type: "module", main: "out/index.js" }));
  const files = await readdir(join(app, "out"), { recursive: true });
  const archive = join(temporary, `${name}.asar`);
  await run(join(ROOT, "node_modules/.bin/asar"), ["pack", app, archive]);
  await rm(app, { recursive: true, force: true });
  const electron: string = require("electron");
  const { stdout } = await run(electron, ["--js-flags=--expose-gc", archive], {
    env: { ...withoutElectronRuntimeFlags(process.env), FIXTURE_USER_DATA: join(temporary, `${name}-data`) },
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const line = stdout.split("\n").find((text) => text.startsWith("RESULT "));
  assert.ok(line, `The ${name} app printed no result.`);
  const result: FixtureResult = JSON.parse(line.slice("RESULT ".length));
  return { files: files.filter((file) => file.endsWith(".json")).length, ...result };
}

interface Report {
  passed: boolean;
  platform: string;
  languages: number;
  catalogs?: number;
  languageFiles?: number;
  differentCatalogs?: string[];
  privateMb?: { bundled: number; disk: number };
  readAllMs?: number;
  german?: string[];
}

const report: Report = { passed: false, platform: process.platform, languages: TRANSLATED_LOCALES.length };
try {
  const [disk, bundled] = await Promise.all([runFixture("disk"), runFixture("bundled")]);
  const different = Object.keys(bundled.digests).filter((key) => bundled.digests[key] !== disk.digests[key]);
  Object.assign(report, {
    catalogs: Object.keys(bundled.digests).length,
    languageFiles: disk.files,
    differentCatalogs: different,
    privateMb: { bundled: bundled.privateMb, disk: disk.privateMb },
    readAllMs: disk.readAllMs,
    german: disk.used,
  });
  assert.match(disk.url, /disk\.asar/u);
  assert.equal(disk.files, (TRANSLATED_LOCALES.length - 1) * 4);
  assert.deepEqual(different, []);
  const untranslated = TRANSLATED_LOCALES.filter((locale) => locale !== "en").flatMap((locale) =>
    ["app", "source", "mobile"].filter((kind) => disk.digests[`${kind}/${locale}`] === disk.digests[`${kind}/en`]),
  );
  assert.deepEqual(untranslated, []);
  assert.deepEqual(disk.used, bundled.used);
  assert.equal(disk.names, bundled.names);
  assert.ok(bundled.privateMb - disk.privateMb >= MINIMUM_SAVED_MB, "The catalogs on disk do not save memory.");
  report.passed = true;
} finally {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(temporary, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
