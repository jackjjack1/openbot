import { Typography } from "heroui-native";
import { useEffect, useState } from "react";
import { useUniwind } from "uniwind";
import { dictationLanguageOptions, recognizerLanguage, serviceLanguage } from "@/features/chat/model/voice-dictation";
import { SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsPicker } from "@/features/settings/components/settings-controls";
import {
  AUTOMATIC_DICTATION_LANGUAGE,
  saveDictationLanguage,
  useDictationLanguage,
} from "@/features/settings/model/dictation-language";
import { SaveError } from "@/shared/components/save-error";
import { haptics } from "@/shared/lib/haptics";
import { phoneLanguages } from "@/shared/lib/phone-languages";
import { recognitionLocales, speechRecognition } from "@/shared/lib/speech-recognition";
import { useText } from "@/shared/lib/text";

export function DictationLanguageSection({
  title,
  footer,
  serviceLanguages,
}: {
  title?: string;
  footer?: string;
  serviceLanguages?: readonly string[];
}) {
  const { theme } = useUniwind();
  const dark = theme === "dark";
  const { t } = useText();
  const language = useDictationLanguage();
  const [supported, setSupported] = useState<string[]>([]);
  const [error, setError] = useState<{ text: string; cause: unknown } | null>(null);
  useEffect(() => {
    const module = speechRecognition;
    if (!module) return;
    let active = true;
    void recognitionLocales(module)
      .then(({ locales }) => {
        if (active) setSupported(locales);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  if (!speechRecognition) return null;
  const chosen = language.value === AUTOMATIC_DICTATION_LANGUAGE ? null : language.value;
  const listed = serviceLanguages ?? supported;
  const selected =
    chosen &&
    (serviceLanguages
      ? serviceLanguage(chosen, serviceLanguages)
      : recognizerLanguage(chosen, supported, phoneLanguages()));
  const options = dictationLanguageOptions(listed, selected, t);
  return (
    <>
      <SettingsSection
        title={title ?? t("mobile.settings.voice.recognition.system")}
        footer={footer ?? t("mobile.settings.dictation.footer")}
      >
        <SettingsRow
          trailing={
            <SettingsPicker
              value={selected ?? AUTOMATIC_DICTATION_LANGUAGE}
              options={[
                { value: AUTOMATIC_DICTATION_LANGUAGE, label: t("mobile.settings.dictation.automatic") },
                ...options.map((option) => ({ value: option.value, label: option.label })),
              ]}
              enabled={language.ready && !language.saving}
              dark={dark}
              label={t("mobile.settings.dictation.language")}
              onChange={(next) => {
                setError(null);
                void haptics.selection();
                void saveDictationLanguage(next).catch((cause: unknown) => {
                  setError({ text: t("mobile.settings.saveFailed"), cause });
                  void haptics.notification("error");
                });
              }}
            />
          }
        >
          <Typography.Paragraph>{t("mobile.settings.dictation.language")}</Typography.Paragraph>
        </SettingsRow>
      </SettingsSection>
      <SaveError error={error?.text ?? null} cause={error?.cause} className="px-4" />
    </>
  );
}
