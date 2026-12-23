import { router, Stack, useLocalSearchParams } from "expo-router";
import { Spinner, Typography } from "heroui-native";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import {
  SettingsContent,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/features/settings/components/settings-content";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { RetryLine } from "@/shared/components/states/state-views";
import { haptics } from "@/shared/lib/haptics";
import { isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { Check } from "@/shared/ui/icons";
import { matchingModels, providerModels, sameChoice, useCleanupModels } from "../model/cleanup-models";
import {
  type CleanupModelChoice,
  loadDictationCleanup,
  setDictationCleanupModel,
  useDictationCleanup,
} from "../model/dictation-cleanup";

export function ComposeCleanupModelScreen() {
  const { t } = useText();
  const accent = String(useCSSVariable("--openbot-accent"));
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const choice = useDictationCleanup((state) => state.choice);
  const [search, setSearch] = useState("");
  useEffect(() => {
    void loadDictationCleanup();
  }, []);
  const models = useCleanupModels(serverId);
  const groups = providerModels(models.data ?? [], choice);
  const matches = matchingModels(groups, search);
  const chosenListed = groups.some((group) => group.models.some((model) => sameChoice(choice, model)));
  const automatic = choice === null || (models.isSuccess && !chosenListed);
  const searching = search.trim().length > 0;
  const check = <Check size={18} color={accent} />;
  const choose = (next: CleanupModelChoice | null) => {
    void haptics.selection();
    setDictationCleanupModel(next);
    router.back();
  };
  const placeholder = t("mobile.emailCompose.cleanModelSearch");

  return (
    <SettingsContent>
      <Stack.Screen options={{ title: t("mobile.emailCompose.cleanModel") }} />
      {isIOS ? (
        <Stack.SearchBar
          placeholder={placeholder}
          autoCapitalize="none"
          hideWhenScrolling={false}
          hideNavigationBar={false}
          onChangeText={(event) => setSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => setSearch("")}
        />
      ) : (
        <SheetFormField
          label={placeholder}
          hideLabel
          appearance="soft"
          placeholder={placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          value={search}
          onChangeText={setSearch}
        />
      )}
      {searching ? null : (
        <SettingsSection>
          <SettingsRow
            checked={automatic}
            disclosure={false}
            trailing={automatic ? check : null}
            onPress={() => choose(null)}
          >
            <Typography.Paragraph>{t("mobile.emailCompose.cleanModelAuto")}</Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      )}
      {matches.map((group) => (
        <SettingsSection key={group.name} title={group.name}>
          {group.models.map((model) => {
            const on = sameChoice(choice, model);
            return (
              <SettingsRow
                key={`${model.provider}/${model.id}`}
                checked={on}
                disclosure={false}
                supportingText={model.name === model.id ? undefined : model.id}
                trailing={on ? check : null}
                onPress={() => choose({ provider: model.provider, model: model.id })}
              >
                <Typography.Paragraph numberOfLines={2}>{model.name}</Typography.Paragraph>
              </SettingsRow>
            );
          })}
        </SettingsSection>
      ))}
      {models.isPending && serverId ? <Spinner size="sm" /> : null}
      {models.isError ? (
        <View className="px-4">
          <RetryLine
            message={t("mobile.emailCompose.modelsFailed")}
            retrying={models.isFetching}
            onRetry={() => void models.refetch()}
          />
        </View>
      ) : null}
      {models.isSuccess && searching && matches.length === 0 ? (
        <SettingsNote>{t("mobile.emailCompose.cleanModelNoMatches")}</SettingsNote>
      ) : null}
    </SettingsContent>
  );
}
