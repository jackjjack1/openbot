import { router, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useEffect } from "react";
import { useUniwind } from "uniwind";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsSwitch } from "@/features/settings/components/settings-controls";
import { useText } from "@/shared/lib/text";
import { providerModels, sameChoice, useCleanupModels } from "../model/cleanup-models";
import { loadDictationCleanup, setDictationCleanup, useDictationCleanup } from "../model/dictation-cleanup";

export function ComposeCleanupScreen() {
  const { t } = useText();
  const { theme } = useUniwind();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const enabled = useDictationCleanup((state) => state.enabled);
  const choice = useDictationCleanup((state) => state.choice);
  useEffect(() => {
    void loadDictationCleanup();
  }, []);
  const models = useCleanupModels(serverId);
  const chosen = providerModels(models.data ?? [], choice)
    .flatMap((group) => group.models)
    .find((model) => sameChoice(choice, model));
  const automatic = choice === null || (models.isSuccess && chosen === undefined);
  const modelName = automatic ? t("mobile.emailCompose.cleanModelAuto") : (chosen?.name ?? choice?.model ?? "");

  return (
    <SettingsContent>
      <SettingsSection footer={t("mobile.emailCompose.cleanNote")}>
        <SettingsRow>
          <SettingsSwitch
            value={enabled}
            disabled={false}
            label={t("mobile.emailCompose.cleanDictation")}
            dark={theme === "dark"}
            onValueChange={setDictationCleanup}
          />
        </SettingsRow>
        <SettingsRow
          value={modelName}
          onPress={() => router.push({ pathname: "/email-compose/dictation-cleanup-model", params: { serverId } })}
        >
          <Typography.Paragraph>{t("mobile.emailCompose.cleanModel")}</Typography.Paragraph>
        </SettingsRow>
      </SettingsSection>
    </SettingsContent>
  );
}
