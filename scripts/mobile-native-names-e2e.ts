import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { TRANSLATED_LOCALES } from "@openbot/i18n";
import { createOpenBotLogger } from "@openbot/logging";
import { iosLanguageTag, NATIVE_NAMES, nativeNames } from "./mobile-native-names";

const ROOT = resolve(import.meta.dirname, "..");
const MOBILE = join(ROOT, "apps/mobile");
const IOS = join(MOBILE, "ios");
const REPORT = join(ROOT, ".openbot-build/mobile-native-names-e2e/report.json");
const TARGETS = ["OpenBot", "ExpoWidgetsTarget"];
const logger = createOpenBotLogger("mobile-native-names-e2e");

const failures: string[] = [];

function check(passed: boolean, message: string): void {
  if (!passed) failures.push(message);
}

function record(value: unknown): DynamicRecord {
  return isDynamicRecord(value) ? value : {};
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function plistJson(path: string): DynamicRecord {
  return record(JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", path], { encoding: "utf8" })));
}

function widgetTexts(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(widgetTexts);
  if (!isDynamicRecord(value)) return [];
  const named = "displayName" in value || "parameters" in value || "type" in value;
  return Object.entries(value).flatMap(([field, entry]) => {
    if (typeof entry !== "string") return widgetTexts(entry);
    const shown = ["displayName", "description", "title"].includes(field) || (field === "name" && !named);
    return shown ? [entry] : [];
  });
}

function appWidgetTexts(): string[] {
  const expo = record(record(JSON.parse(readFileSync(join(MOBILE, "app.json"), "utf8"))).expo);
  const plugins = Array.isArray(expo.plugins) ? expo.plugins : [];
  const plugin = plugins.find((entry) => Array.isArray(entry) && entry[0] === "expo-widgets");
  return widgetTexts(record(plugin[1]).widgets);
}

function shortcutTexts(source: string): string[] {
  const discoverable = source
    .split(/^(?=@available\(iOS 26\.0, \*\)$)/mu)
    .filter((part) => !part.includes("static let isDiscoverable = false"))
    .join("");
  const named =
    /(?:static let title: LocalizedStringResource = |IntentDescription\(\s*|shortTitle: |requestValueDialog: |needsValueError\(|\btitle: |Summary\()"((?:[^"\\]|\\.)*)"/gu;
  return [...discoverable.matchAll(named)].map((match) => (match[1] ?? "").replace(/\\\(\\\.\$(\w+)\)/gu, "{$1}"));
}

function targetStrings(project: DynamicRecord, target: string): string[] {
  const objects = record(project.objects);
  const object = (id: string) => record(objects[id]);
  const native = Object.values(objects)
    .map(record)
    .find((entry) => entry.isa === "PBXNativeTarget" && entry.name === target);
  return texts(native?.buildPhases)
    .map(object)
    .filter((phase) => phase.isa === "PBXResourcesBuildPhase")
    .flatMap((phase) => texts(phase.files))
    .map((file) => String(object(String(object(file).fileRef)).path))
    .filter((path) => path.endsWith("Localizable.strings"))
    .sort();
}

const madeHere = !existsSync(IOS);
try {
  for (let pass = 0; pass < 2; pass += 1) {
    execFileSync(
      "node",
      [join(ROOT, "node_modules/.bin/expo"), "prebuild", "--platform", "ios", "--no-clean", "--no-install"],
      { cwd: MOBILE, stdio: "ignore", env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" } },
    );
  }

  const languages = TRANSLATED_LOCALES.map((locale) => ({ locale, tag: iosLanguageTag(locale) }));
  for (const { locale, tag } of languages) {
    const strings = plistJson(join(IOS, `OpenBot/Supporting/${tag}.lproj/Localizable.strings`));
    for (const [english, expected] of nativeNames(locale)) {
      const actual = strings[english];
      check(actual === expected, `${tag}: "${english}" is ${JSON.stringify(actual)}, not "${expected}".`);
    }
  }

  const project = plistJson(join(IOS, "OpenBot.xcodeproj/project.pbxproj"));
  for (const target of TARGETS) {
    const files = targetStrings(project, target);
    check(files.length === languages.length, `${target} has ${files.length} string files, not ${languages.length}.`);
    for (const { tag } of languages) {
      check(
        files.some((path) => path.includes(`${tag}.lproj/`)),
        `${target} has no ${tag} strings.`,
      );
    }
  }

  const shortcuts = readFileSync(join(IOS, "OpenBot/ShortcutIntents.swift"), "utf8");
  const shown = new Set([...appWidgetTexts(), ...shortcutTexts(shortcuts)]);
  for (const text of shown) check(text in NATIVE_NAMES, `"${text}" shows in iOS and has no translation key.`);
  for (const text of Object.keys(NATIVE_NAMES)) check(shown.has(text), `"${text}" does not show in iOS.`);

  mkdirSync(join(REPORT, ".."), { recursive: true });
  writeFileSync(
    REPORT,
    `${JSON.stringify({ passed: failures.length === 0, languages: languages.length, names: shown.size, targets: TARGETS, failures }, null, 2)}\n`,
  );
} finally {
  if (madeHere) rmSync(IOS, { recursive: true, force: true });
}

if (failures.length > 0) {
  logger.error(`Native names: ${failures.length} failures.\n${failures.join("\n")}`);
  process.exitCode = 1;
} else {
  logger.info(`Native names passed. Report: ${REPORT}`);
}
