import type { TranslatedLocale } from "./locale";
import type { PhoneSettingNameKey, SettingNameKey } from "./setting-name-keys";
import { settingNameTable } from "./setting-name-table";

export type { PhoneSettingNameKey, SettingNameKey } from "./setting-name-keys";

export function settingName(key: SettingNameKey | PhoneSettingNameKey, locale: TranslatedLocale): string {
  return settingNameTable[`${locale}/${key}`] ?? settingNameTable[`en/${key}`] ?? key;
}
