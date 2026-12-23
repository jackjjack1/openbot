import { EMAIL_LIMITS } from "@openbot/contracts/ipc";
import { Stack, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useBackWhenFinished } from "@/features/email/accounts/email-accounts-parts";
import { useEmailMailbox, useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import { emailHueColor, freeTagHue, sameName, TAG_COLORS } from "@/features/email/model/email-model";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";
import { Check } from "@/shared/ui/icons";

export function EmailTagScreen() {
  const { t } = useText();
  const params = useLocalSearchParams<{ serverId: string; tagId?: string; key?: string }>();
  const serverId = params.serverId;
  const { mailbox, access } = useEmailMailbox(serverId);
  const overview = useMailboxState(mailbox, (state) => state.overview);
  const tag = params.tagId ? overview?.tags.find((entry) => entry.id === params.tagId) : undefined;
  const background = String(useThemeColor("background"));
  const [initial] = useState(() => ({
    name: tag?.name ?? "",
    hue: tag?.hue ?? freeTagHue((overview?.tags ?? []).map((entry) => entry.hue)),
  }));
  const [name, setName] = useState(initial.name);
  const [hue, setHue] = useState(initial.hue);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const [finished, setFinished] = useState(false);

  const trimmed = name.trim();
  const taken =
    trimmed !== "" &&
    (overview?.tags ?? []).some((entry) => entry.id !== params.tagId && sameName(entry.name, trimmed));
  const problem = taken ? t("mobile.email.tags.taken", { name: trimmed }) : null;
  const available = access.available && overview !== null && (!params.tagId || tag !== undefined);
  const dirty = trimmed !== initial.name || hue !== initial.hue;
  const valid = trimmed !== "" && problem === null;
  useDiscardGuard(!finished && (dirty || saving), { busy: () => pending.current });
  useBackWhenFinished(finished, params.key !== undefined);

  async function save() {
    if (!available || !valid || !dirty || finished || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    const saved = tag
      ? await mailbox.updateTag(tag.id, {
          ...(trimmed !== tag.name ? { name: trimmed } : {}),
          ...(hue !== tag.hue ? { hue } : {}),
        })
      : await mailbox.createTag(trimmed, hue);
    pending.current = false;
    setSaving(false);
    if (saved === null) {
      void haptics.notification("error");
      setError(t("mobile.email.page.failed"));
      return;
    }
    void haptics.notification("success");
    if (!tag && params.key) mailbox.setTag(params.key, saved, true);
    setFinished(true);
  }

  return (
    <SheetScrollView
      className="bg-sheet"
      contentContainerClassName="gap-5 px-5 pb-safe-offset-5 pt-5"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: tag ? t("mobile.email.tags.editTitle") : t("mobile.email.tags.new") }} />
      <SheetSaveAction
        dirty={dirty}
        canSave={available && valid}
        pending={saving}
        label={tag ? t("mobile.email.tags.save") : t("mobile.email.tags.create")}
        onSave={() => void save()}
      />
      <SheetFormField
        label={t("mobile.email.tags.name")}
        placeholder={t("mobile.emailAccounts.tag.namePlaceholder")}
        value={name}
        onChangeText={(value) => {
          setName(value);
          setError(null);
        }}
        editable={!saving}
        maxLength={EMAIL_LIMITS.tagName}
        autoFocus={!tag}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        error={problem ?? undefined}
      />
      <View className="gap-2">
        <Typography type="body-xs" className="px-1 text-grouped-secondary">
          {t("mobile.email.tags.color")}
        </Typography>
        <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-3 rounded-grouped bg-grouped p-4">
          {TAG_COLORS.map((color) => {
            const chosen = hue === color.hue;
            return (
              <Pressable
                key={color.hue}
                accessibilityRole="radio"
                accessibilityLabel={t(color.name)}
                accessibilityState={{ checked: chosen, disabled: saving }}
                disabled={saving}
                className="size-10 items-center justify-center rounded-full"
                style={({ pressed }) => ({ backgroundColor: emailHueColor(color.hue), opacity: pressed ? 0.7 : 1 })}
                onPress={() => {
                  void haptics.selection();
                  setHue(color.hue);
                }}
              >
                {chosen ? <Check size={18} color={background} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
      {!access.available ? (
        <Typography.Paragraph className="text-muted" style={typeScale.preview}>
          {access.online ? t("mobile.email.unsupported") : t("mobile.email.offline")}
        </Typography.Paragraph>
      ) : null}
      {error ? <Typography.Paragraph className="text-danger-text">{error}</Typography.Paragraph> : null}
    </SheetScrollView>
  );
}
