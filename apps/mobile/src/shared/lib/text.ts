import { type AppLanguage, formatLocale, resolveLocale, type TranslatedLocale } from "@openbot/i18n/mobile";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useAppLanguage } from "@/features/settings/model/app-language";
import { phoneCalendar, phoneLanguages, phoneUses24HourClock } from "./phone-languages";
import { type MobileText, textFor } from "./text-value";

export type { MobileText } from "./text-value";

interface PhoneSettings {
  locale: string;
  calendar: string | null;
  uses24HourClock: boolean | null;
}

function readPhoneSettings(): PhoneSettings {
  return {
    locale: phoneLanguages()[0] ?? "en",
    calendar: phoneCalendar(),
    uses24HourClock: phoneUses24HourClock(),
  };
}

let phoneSettings: PhoneSettings | null = null;
const phoneSettingsListeners = new Set<() => void>();

function samePhoneSettings(left: PhoneSettings, right: PhoneSettings | null): boolean {
  return (
    left.locale === right?.locale && left.calendar === right.calendar && left.uses24HourClock === right.uses24HourClock
  );
}

function phoneSettingsNow(): PhoneSettings {
  if (phoneSettings === null) {
    phoneSettings = readPhoneSettings();
    AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      const next = readPhoneSettings();
      if (samePhoneSettings(next, phoneSettings)) return;
      phoneSettings = next;
      for (const notify of phoneSettingsListeners) notify();
    });
  }
  return phoneSettings;
}

function subscribePhoneSettings(listener: () => void) {
  phoneSettingsListeners.add(listener);
  return () => {
    phoneSettingsListeners.delete(listener);
  };
}

function withLocaleSetting(tag: string, setting: string): string {
  const extended = tag.includes("-u-") ? tag.replace("-u-", `-u-${setting}-`) : `${tag}-u-${setting}`;
  try {
    return Intl.getCanonicalLocales(extended)[0] ?? tag;
  } catch {
    return tag;
  }
}

function withPhoneCalendar(tag: string, calendar: string | null): string {
  if (!calendar || calendar === "iso8601" || tag.includes("-ca-")) return tag;
  return withLocaleSetting(tag, `ca-${calendar}`);
}

const HOUR_CYCLE_SETTING = /-hc-h\d\d/u;

function withPhoneClock(tag: string, uses24HourClock: boolean | null): string {
  if (uses24HourClock === null) return tag;
  const setting = uses24HourClock ? "hc-h23" : "hc-h12";
  return HOUR_CYCLE_SETTING.test(tag)
    ? tag.replace(HOUR_CYCLE_SETTING, `-${setting}`)
    : withLocaleSetting(tag, setting);
}

let lastDateFormatLocale: { language: AppLanguage; settings: PhoneSettings; tag: string } | null = null;

function dateFormatLocale(language: AppLanguage, settings: PhoneSettings): string {
  const last = lastDateFormatLocale;
  if (last && last.language === language && last.settings === settings) return last.tag;
  const calendarTag = withPhoneCalendar(formatLocale(language, settings.locale), settings.calendar);
  const tag = withPhoneClock(calendarTag, settings.uses24HourClock);
  lastDateFormatLocale = { language, settings, tag };
  return tag;
}

const texts = new Map<string, MobileText>();

function sharedText(locale: TranslatedLocale, numbers: string): MobileText {
  const key = `${locale}\u0000${numbers}`;
  const cached = texts.get(key);
  if (cached) return cached;
  const text = textFor(locale, numbers);
  texts.set(key, text);
  return text;
}

export function currentText(): MobileText {
  const language = useAppLanguage.getState().value;
  const settings = phoneSettingsNow();
  return sharedText(resolveLocale(language, settings.locale), dateFormatLocale(language, settings));
}

export function currentLocale(): TranslatedLocale {
  return resolveLocale(useAppLanguage.getState().value, phoneSettingsNow().locale);
}

function isTranslatedLanguage(tag: string): boolean {
  return /^en\b/iu.test(tag) || resolveLocale("system", tag) !== "en";
}

export function systemNamesText(): MobileText {
  const locale = resolveLocale("system", phoneLanguages().find(isTranslatedLanguage) ?? "en");
  return sharedText(locale, locale);
}

export function useText(): MobileText {
  const language = useAppLanguage((state) => state.value);
  const settings = useSyncExternalStore(subscribePhoneSettings, phoneSettingsNow);
  return sharedText(resolveLocale(language, settings.locale), dateFormatLocale(language, settings));
}
