import { router, Stack, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { Pressable, View } from "react-native";
import { useEmailMailbox, useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import { FOLDER_ICONS, folderOf } from "@/features/email/model/email-model";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { Folder } from "@/shared/ui/icons";

export function EmailFolderIconScreen() {
  const { t } = useText();
  const { serverId, accountId, path } = useLocalSearchParams<{ serverId: string; accountId: string; path: string }>();
  const { mailbox, access } = useEmailMailbox(serverId);
  const overview = useMailboxState(mailbox, (state) => state.overview);
  const folder = folderOf(overview, accountId, path);
  const [accent, muted] = useThemeColor(["accent", "muted"]);
  const pick = (icon: string | null) => {
    if (!folder) return;
    void haptics.selection();
    mailbox.setFolderIcon(folder.accountId, folder.path, icon);
    router.back();
  };
  return (
    <SettingsContent>
      <Stack.Screen options={{ title: folder?.name ?? t("mobile.email.folderIcon.title") }} />
      {!access.available || !folder ? (
        <Typography.Paragraph className="px-4 text-muted">
          {access.online ? t("mobile.email.folderIcon.missing") : t("mobile.email.offline")}
        </Typography.Paragraph>
      ) : (
        <>
          <SettingsSection title={t("mobile.email.folders.icon")}>
            <View className="flex-row flex-wrap justify-center gap-1 p-3">
              {FOLDER_ICONS.map((icon) => {
                const chosen = folder.icon === icon;
                return (
                  <Pressable
                    key={icon}
                    accessibilityRole="radio"
                    accessibilityLabel={t("mobile.email.folders.useIcon", { emoji: icon })}
                    accessibilityState={{ checked: chosen }}
                    className="size-12 items-center justify-center rounded-xl"
                    style={({ pressed }) => ({
                      opacity: pressed ? 0.6 : 1,
                      borderWidth: 2,
                      borderColor: chosen ? String(accent) : "transparent",
                    })}
                    onPress={() => pick(icon)}
                  >
                    <Typography.Paragraph style={{ fontSize: 26, lineHeight: 32 }}>{icon}</Typography.Paragraph>
                  </Pressable>
                );
              })}
            </View>
          </SettingsSection>
          {folder.icon !== null ? (
            <SettingsSection>
              <SettingsRow
                disclosure={false}
                leading={<Folder size={20} color={String(muted)} />}
                onPress={() => pick(null)}
              >
                <Typography.Paragraph>{t("mobile.email.folders.removeIcon")}</Typography.Paragraph>
              </SettingsRow>
            </SettingsSection>
          ) : null}
        </>
      )}
    </SettingsContent>
  );
}
