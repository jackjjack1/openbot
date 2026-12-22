import { APP_LANGUAGE_OPTIONS } from "@openbot/i18n/languages";
import { Typography } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import { useUniwind } from "uniwind";
import { LanguageScene, languageStage } from "@/features/settings/components/language-scene";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsPicker } from "@/features/settings/components/settings-controls";
import { saveAppLanguage, useAppLanguage } from "@/features/settings/model/app-language";
import { offerLayoutRestart } from "@/features/settings/model/layout-direction";
import { useBloubColors } from "@/shared/components/bloub-stage/bloub-look";
import { haptics } from "@/shared/lib/haptics";
import { useSaveFailure } from "@/shared/lib/save-failure";
import { useText } from "@/shared/lib/text";

function AppLanguageSection({ dark }: { dark: boolean }) {
  const { t } = useText();
  const language = useAppLanguage();
  const colors = useBloubColors();
  const { failure, fail, clear } = useSaveFailure();
  const offerRestart = () => offerLayoutRestart(colors.dark ? colors.dimBody : colors.body, fail);
  return (
    <SettingsSection failure={failure} footer={t("mobile.settings.language.footer")}>
      <SettingsRow
        trailing={
          <SettingsPicker
            value={language.value}
            options={APP_LANGUAGE_OPTIONS.map((option) => ({
              value: option.id,
              label: option.id === "system" ? t("mobile.settings.language.system") : option.label,
            }))}
            enabled={language.ready && !language.saving}
            dark={dark}
            label={t("mobile.settings.language.row")}
            onChange={(next) => {
              clear();
              void haptics.selection();
              void saveAppLanguage(next).then(offerRestart, fail);
            }}
          />
        }
      >
        <Typography.Paragraph>{t("mobile.settings.language.row")}</Typography.Paragraph>
      </SettingsRow>
    </SettingsSection>
  );
}

export function LanguageSettingsScreen() {
  const { theme } = useUniwind();
  const { locale } = useText();
  const [stage, setStage] = useState(() => languageStage(0, 0));
  return (
    <View
      className="flex-1"
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setStage(languageStage(width, height));
      }}
    >
      <SettingsContent>
        <AppLanguageSection dark={theme === "dark"} />
        <View style={{ height: stage.height }} />
      </SettingsContent>
      <LanguageScene locale={locale} stage={stage} />
    </View>
  );
}
