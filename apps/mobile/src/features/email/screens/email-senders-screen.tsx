import { Stack, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useState } from "react";
import { View } from "react-native";
import { SenderAvatar } from "@/features/email/components/email-marks";
import { useEmailMailbox, useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import { type EmailSender, folderLabel, folderOf } from "@/features/email/model/email-model";
import {
  SettingsContent,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/features/settings/components/settings-content";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { Check } from "@/shared/ui/icons";

export function EmailSendersScreen() {
  const { t, format } = useText();
  const { serverId, accountId, path } = useLocalSearchParams<{ serverId: string; accountId: string; path: string }>();
  const { mailbox, access } = useEmailMailbox(serverId);
  const overview = useMailboxState(mailbox, (state) => state.overview);
  useMailboxState(mailbox, (state) => state.threads);
  const accent = String(useThemeColor("accent"));
  const folder = folderOf(overview, accountId, path);
  const rules = (overview?.rules ?? []).filter((rule) => rule.accountId === accountId);
  const known = mailbox.knownSenders(accountId);
  const listed = new Set(known.map((entry) => entry.address));
  const ruled: EmailSender[] = rules
    .filter((rule) => rule.folderPath === path && !listed.has(rule.address.toLowerCase()))
    .map((rule) => ({ address: rule.address.toLowerCase(), name: rule.address, count: 0 }));
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const all = [...ruled, ...known];
  const senders =
    needle === ""
      ? all
      : all.filter((entry) => entry.address.includes(needle) || entry.name.toLowerCase().includes(needle));
  const placeholder = t("mobile.email.senders.search");
  const ruleFor = (address: string) => rules.find((rule) => rule.address.toLowerCase() === address);

  return (
    <SettingsContent>
      <Stack.Screen
        options={{
          title: folder ? t("mobile.email.senders.addTo", { folder: folder.name }) : t("mobile.email.senders.title"),
        }}
      />
      {access.available && folder && all.length > 0 ? (
        isIOS ? (
          <Stack.SearchBar
            placeholder={placeholder}
            autoCapitalize="none"
            hideWhenScrolling={false}
            hideNavigationBar={false}
            obscureBackground={false}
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
            value={search}
            onChangeText={setSearch}
          />
        )
      ) : null}
      {!access.available || !folder ? (
        <Typography.Paragraph className="px-4 text-muted">
          {access.online ? t("mobile.email.folderIcon.missing") : t("mobile.email.offline")}
        </Typography.Paragraph>
      ) : all.length === 0 ? (
        <Typography.Paragraph className="px-4 text-muted">{t("mobile.email.senders.empty")}</Typography.Paragraph>
      ) : senders.length === 0 ? (
        <SettingsNote>{t("mobile.email.senders.noMatches")}</SettingsNote>
      ) : (
        <View className="gap-2">
          <SettingsSection>
            {senders.map((entry) => {
              const rule = ruleFor(entry.address);
              const inFolder = rule?.folderPath === path;
              const elsewhere = rule && !inFolder ? folderLabel(overview, accountId, rule.folderPath) : null;
              return (
                <SettingsRow
                  key={entry.address}
                  disclosure={false}
                  checked={inFolder}
                  multiple
                  accessibilityLabel={entry.name}
                  leading={<SenderAvatar person={{ name: entry.name, address: entry.address }} size={30} />}
                  supportingText={entry.name === entry.address ? undefined : entry.address}
                  trailing={
                    <View className="flex-row items-center gap-2">
                      <Typography.Paragraph className="text-grouped-secondary" numberOfLines={1}>
                        {elsewhere ?? (entry.count > 0 ? format.number(entry.count) : "")}
                      </Typography.Paragraph>
                      {inFolder ? <Check size={18} color={accent} /> : <View className="size-[18px]" />}
                    </View>
                  }
                  onPress={() => mailbox.fileSender(accountId, entry.address, inFolder ? null : path)}
                >
                  <Typography.Paragraph numberOfLines={1}>{entry.name}</Typography.Paragraph>
                </SettingsRow>
              );
            })}
          </SettingsSection>
          <SettingsNote>{t("mobile.email.senders.note", { folder: folder.name })}</SettingsNote>
        </View>
      )}
    </SettingsContent>
  );
}
