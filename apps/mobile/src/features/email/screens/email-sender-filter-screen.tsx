import { Stack, useLocalSearchParams, useNavigation } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { SenderPicture } from "@/features/email/components/email-marks";
import { useEmailMailbox, useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import { useSenderPictures } from "@/features/email/hooks/use-sender-pictures";
import { type EmailSender, filteredSenders, senderLabelIn } from "@/features/email/model/email-model";
import {
  SettingsContent,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/features/settings/components/settings-content";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { haptics } from "@/shared/lib/haptics";
import { isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { Check, Users } from "@/shared/ui/icons";

const PICTURE_SIZE = 30;

export function EmailSenderFilterScreen() {
  const { t, format } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const sheetStack = useNavigation().getParent();
  const { mailbox } = useEmailMailbox(serverId);
  const threads = useMailboxState(mailbox, (state) => state.threads);
  const filter = useMailboxState(mailbox, (state) => state.filter);
  const keptUnread = useMailboxState(mailbox, (state) => state.keptUnread);
  const sender = useMailboxState(mailbox, (state) => state.sender);
  const pictures = useSenderPictures(serverId);
  const [accent, muted] = useThemeColor(["accent", "muted"]);
  const [search, setSearch] = useState("");
  const senders = useMemo(() => {
    const found = filteredSenders(threads, filter, keptUnread);
    if (sender === null || found.some((entry) => entry.address === sender)) return found;
    const chosen: EmailSender = { address: sender, name: senderLabelIn(threads, sender), count: 0 };
    return [chosen, ...found];
  }, [threads, filter, keptUnread, sender]);
  const words = search.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const matches =
    words.length === 0
      ? senders
      : senders.filter((entry) =>
          words.every((word) => `${entry.name} ${entry.address}`.toLocaleLowerCase().includes(word)),
        );
  const choose = (address: string | null) => {
    void haptics.selection();
    mailbox.setSender(address);
    sheetStack?.goBack();
  };
  const placeholder = t("mobile.email.senders.search");
  const checkmark = (on: boolean) =>
    on ? <Check size={18} color={String(accent)} /> : <View className="size-[18px]" />;

  return (
    <SettingsContent>
      <Stack.Screen options={{ title: t("mobile.email.filter.fromTitle") }} />
      {isIOS ? (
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
      )}
      {words.length === 0 ? (
        <SettingsSection>
          <SettingsRow
            disclosure={false}
            checked={sender === null}
            accessibilityLabel={t("mobile.email.filter.anyone")}
            leading={
              <View
                className="items-center justify-center rounded-full bg-control"
                style={{ width: PICTURE_SIZE, height: PICTURE_SIZE }}
              >
                <Users size={16} color={String(muted)} />
              </View>
            }
            trailing={checkmark(sender === null)}
            onPress={() => choose(null)}
          >
            <Typography.Paragraph numberOfLines={1}>{t("mobile.email.filter.anyone")}</Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      ) : null}
      {matches.length > 0 ? (
        <SettingsSection>
          {matches.map((entry) => {
            const on = sender === entry.address;
            return (
              <SettingsRow
                key={entry.address}
                disclosure={false}
                checked={on}
                accessibilityLabel={entry.name}
                leading={
                  <SenderPicture
                    person={{ name: entry.name, address: entry.address }}
                    pictures={pictures(entry.address)}
                    size={PICTURE_SIZE}
                  />
                }
                supportingText={entry.name === entry.address ? undefined : entry.address}
                trailing={
                  <View className="flex-row items-center gap-2">
                    {entry.count > 0 ? (
                      <Typography.Paragraph className="text-grouped-secondary" numberOfLines={1}>
                        {format.number(entry.count)}
                      </Typography.Paragraph>
                    ) : null}
                    {checkmark(on)}
                  </View>
                }
                onPress={() => choose(entry.address)}
              >
                <Typography.Paragraph numberOfLines={1}>{entry.name}</Typography.Paragraph>
              </SettingsRow>
            );
          })}
        </SettingsSection>
      ) : words.length > 0 ? (
        <SettingsNote>{t("mobile.email.senders.noMatches")}</SettingsNote>
      ) : null}
    </SettingsContent>
  );
}
