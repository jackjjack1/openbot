import { router, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useEmailEntry } from "@/features/email/hooks/use-email-access";
import { DRAWER_PAGES, usePushFromAgentList } from "@/features/servers/model/drawer-navigation";
import {
  SettingsContent,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/features/settings/components/settings-content";
import { RowIcon } from "@/features/settings/components/settings-row-icon";
import { isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { Mail } from "@/shared/ui/icons";

export function ServerExperimentalScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const email = useEmailEntry(serverId);
  const pushFromAgentList = usePushFromAgentList();
  const openEmail = isIOS ? pushFromAgentList : router.dismissTo;
  return (
    <SettingsContent>
      {email === "hidden" ? (
        <SettingsNote>{t("mobile.server.experimental.empty")}</SettingsNote>
      ) : (
        <SettingsSection footer={t("mobile.server.experimental.footer")}>
          <SettingsRow
            leading={<RowIcon icon={Mail} />}
            disabled={email === "disabled"}
            onPress={() => openEmail({ pathname: DRAWER_PAGES.email, params: { serverId } })}
          >
            <Typography.Paragraph>{t("mobile.server.experimental.email")}</Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      )}
    </SettingsContent>
  );
}
