import { EMAIL_LIMITS, type EmailAccount, emailDomainOf } from "@openbot/contracts/ipc";
import { Button, Input, Typography } from "heroui-native";
import { type PropsWithChildren, type ReactNode, type RefObject, useState } from "react";
import { type TextInputInstance, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useCSSVariable, useUniwind } from "uniwind";
import { SettingsSection } from "@/features/settings/components/settings-content";
import { type MenuAction, MenuView } from "@/shared/components/menu-view";
import { haptics } from "@/shared/lib/haptics";
import { useReducedMotion } from "@/shared/lib/motion";
import { useText } from "@/shared/lib/text";
import { ChevronDown } from "@/shared/ui/icons";
import { addressesOf } from "../model/compose-reply";

const FIELD_INPUT =
  "min-h-12 flex-1 border-0 bg-transparent px-0 py-0 font-sans text-[1rem] shadow-none ios:shadow-none android:[elevation:0] android:focus:border-transparent ios:outline-transparent ios:focus:outline-transparent";
const FRAMELESS = { boxShadow: "none" } as const;
const OTHER_ACTION = "other";
const COPY_ROW_ENTER = FadeIn.duration(200);

export interface ComposeFieldsProps {
  accounts: readonly EmailAccount[];
  account: EmailAccount | undefined;
  from: string;
  other: string | null;
  to: string;
  cc: string;
  ccShown: boolean;
  bcc: string | null;
  bccShown: boolean;
  subject: string;
  replyAll: readonly string[];
  replyingAll: boolean;
  editable: boolean;
  toInput: RefObject<TextInputInstance | null>;
  onFrom: (account: EmailAccount, address: string) => void;
  onOther: (text: string | null) => void;
  onTo: (text: string) => void;
  onCc: (text: string) => void;
  onBcc: (text: string) => void;
  onShowCopies: () => void;
  onReplyAll: () => void;
  onSubject: (text: string) => void;
}

function FieldRow({ label, trailing, children }: PropsWithChildren<{ label: string; trailing?: ReactNode }>) {
  return (
    <View className="min-h-12 flex-row items-center gap-3 px-4">
      <Typography.Paragraph className="w-20 text-grouped-secondary" numberOfLines={1}>
        {label}
      </Typography.Paragraph>
      <View className="min-w-0 flex-1 flex-row items-center">{children}</View>
      {trailing}
    </View>
  );
}

function AddressInput({
  label,
  placeholder,
  value,
  editable,
  autoFocus = false,
  inputRef,
  onChangeText,
}: {
  label: string;
  placeholder: string;
  value: string;
  editable: boolean;
  autoFocus?: boolean;
  inputRef?: RefObject<TextInputInstance | null>;
  onChangeText: (text: string) => void;
}) {
  return (
    <Input
      ref={inputRef}
      accessibilityLabel={label}
      value={value}
      editable={editable}
      autoFocus={autoFocus}
      placeholder={placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      keyboardType="email-address"
      textContentType="emailAddress"
      variant="primary"
      background={null}
      style={FRAMELESS}
      className={FIELD_INPUT}
      onChangeText={onChangeText}
    />
  );
}

function FromMenu({
  accounts,
  account,
  from,
  other,
  editable,
  onFrom,
  onOther,
}: Pick<ComposeFieldsProps, "accounts" | "account" | "from" | "other" | "editable" | "onFrom" | "onOther">) {
  const { t } = useText();
  const { theme } = useUniwind();
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  const sections: MenuAction[] = accounts.map((entry, accountIndex) => ({
    id: `account-${accountIndex}`,
    title: entry.name.trim() || entry.address,
    displayInline: true,
    subactions: addressesOf(entry).map((address, addressIndex) => ({
      id: `from-${accountIndex}-${addressIndex}`,
      title: address,
      state:
        other === null && entry.id === account?.id && address.toLowerCase() === from.toLowerCase()
          ? ("on" as const)
          : ("off" as const),
    })),
  }));
  const catchAll = accounts.some((entry) => entry.catchAll);
  const actions: MenuAction[] = catchAll
    ? [
        ...sections,
        {
          id: "other-section",
          title: "",
          displayInline: true,
          subactions: [
            {
              id: OTHER_ACTION,
              title: t("mobile.emailCompose.otherAddress"),
              image: "plus",
              state: other === null ? "off" : "on",
            },
          ],
        },
      ]
    : sections;
  const shown = other === null ? from : t("mobile.emailCompose.otherAddress");
  const choices = accounts.reduce((total, entry) => total + addressesOf(entry).length, 0);
  const trigger = (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={t("mobile.emailCompose.fromAddress", { address: shown })}
      accessibilityState={{ disabled: !editable }}
      className="min-h-12 min-w-0 flex-1 flex-row items-center gap-1"
    >
      <Typography.Paragraph className="min-w-0 shrink" numberOfLines={1}>
        {shown}
      </Typography.Paragraph>
      {editable && (choices > 1 || catchAll) ? <ChevronDown size={16} color={muted} /> : null}
    </View>
  );
  if (!editable || (choices < 2 && !catchAll)) return trigger;
  return (
    <MenuView
      colorScheme={theme === "dark" ? "dark" : "light"}
      style={{ flex: 1 }}
      title={t("mobile.emailCompose.from")}
      actions={actions}
      onPressAction={({ nativeEvent }) => {
        void haptics.selection();
        if (nativeEvent.event === OTHER_ACTION) {
          onOther(other ?? "");
          return;
        }
        const match = /^from-(\d+)-(\d+)$/u.exec(nativeEvent.event);
        const entry = match ? accounts[Number(match[1])] : undefined;
        const address = entry && match ? addressesOf(entry)[Number(match[2])] : undefined;
        if (entry && address) onFrom(entry, address);
      }}
    >
      {trigger}
    </MenuView>
  );
}

function CopyRow({
  label,
  placeholder,
  value,
  editable,
  revealed,
  autoFocus,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  editable: boolean;
  revealed: boolean;
  autoFocus: boolean;
  onChange: (text: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <Animated.View entering={revealed && !reducedMotion ? COPY_ROW_ENTER : undefined}>
      <FieldRow label={label}>
        <AddressInput
          label={label}
          placeholder={placeholder}
          value={value}
          editable={editable}
          autoFocus={autoFocus}
          onChangeText={onChange}
        />
      </FieldRow>
    </Animated.View>
  );
}

function ToTrailing({
  replyAll,
  replyingAll,
  copiesHidden,
  bccAvailable,
  onReplyAll,
  onShowCopies,
}: {
  replyAll: boolean;
  replyingAll: boolean;
  copiesHidden: boolean;
  bccAvailable: boolean;
  onReplyAll: () => void;
  onShowCopies: () => void;
}) {
  const { t } = useText();
  if (!replyAll && !copiesHidden) return null;
  return (
    <View className="flex-row items-center">
      {replyAll ? (
        <Button
          size="sm"
          variant={replyingAll ? "secondary" : "ghost"}
          className="px-2"
          accessibilityState={{ selected: replyingAll }}
          onPress={() => {
            void haptics.selection();
            onReplyAll();
          }}
        >
          <Button.Label>{t("mobile.emailCompose.replyAll")}</Button.Label>
        </Button>
      ) : null}
      {copiesHidden ? (
        <Button
          size="sm"
          variant="ghost"
          className="px-2"
          accessibilityLabel={bccAvailable ? t("mobile.emailCompose.addCopies") : t("mobile.emailCompose.addCc")}
          onPress={() => {
            void haptics.selection();
            onShowCopies();
          }}
        >
          <Button.Label>{bccAvailable ? t("mobile.emailCompose.copies") : t("mobile.emailCompose.cc")}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}

export function ComposeFields(props: ComposeFieldsProps) {
  const { t } = useText();
  const { account, other, editable } = props;
  const [revealed, setRevealed] = useState(false);
  const otherDomain = account?.catchAll ? emailDomainOf(account.address) : null;
  const bccAvailable = props.bcc !== null;
  const copiesHidden = !props.ccShown || (bccAvailable && !props.bccShown);
  const showCopies = () => {
    setRevealed(true);
    props.onShowCopies();
  };
  return (
    <SettingsSection>
      <FieldRow label={t("mobile.emailCompose.from")}>
        <FromMenu {...props} />
      </FieldRow>
      {other !== null ? (
        <FieldRow label={t("mobile.emailCompose.address")}>
          <Input
            accessibilityLabel={t("mobile.emailCompose.otherAddress")}
            value={other}
            editable={editable}
            autoFocus={other === ""}
            placeholder={
              otherDomain
                ? t("mobile.emailCompose.otherPlaceholder", { domain: otherDomain })
                : t("mobile.emailCompose.toPlaceholder")
            }
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            variant="primary"
            background={null}
            style={FRAMELESS}
            className={FIELD_INPUT}
            onChangeText={(text) => props.onOther(text)}
          />
        </FieldRow>
      ) : null}
      <FieldRow
        label={t("mobile.emailCompose.to")}
        trailing={
          editable ? (
            <ToTrailing
              replyAll={props.replyAll.length > 0}
              replyingAll={props.replyingAll}
              copiesHidden={copiesHidden}
              bccAvailable={bccAvailable}
              onReplyAll={props.onReplyAll}
              onShowCopies={showCopies}
            />
          ) : null
        }
      >
        <AddressInput
          label={t("mobile.emailCompose.to")}
          placeholder={t("mobile.emailCompose.toPlaceholder")}
          value={props.to}
          editable={editable}
          inputRef={props.toInput}
          onChangeText={props.onTo}
        />
      </FieldRow>
      {props.ccShown ? (
        <CopyRow
          label={t("mobile.emailCompose.cc")}
          placeholder={t("mobile.emailCompose.ccPlaceholder")}
          value={props.cc}
          editable={editable}
          revealed={revealed}
          autoFocus={revealed && props.cc === ""}
          onChange={props.onCc}
        />
      ) : null}
      {props.bcc !== null && props.bccShown ? (
        <CopyRow
          label={t("mobile.emailCompose.bcc")}
          placeholder={t("mobile.emailCompose.bccPlaceholder")}
          value={props.bcc}
          editable={editable}
          revealed={revealed}
          autoFocus={false}
          onChange={props.onBcc}
        />
      ) : null}
      <FieldRow label={t("mobile.emailCompose.subject")}>
        <Input
          accessibilityLabel={t("mobile.emailCompose.subject")}
          placeholder={t("mobile.emailCompose.subjectPlaceholder")}
          value={props.subject}
          editable={editable}
          maxLength={EMAIL_LIMITS.subject}
          variant="primary"
          background={null}
          style={FRAMELESS}
          className={FIELD_INPUT}
          onChangeText={props.onSubject}
        />
      </FieldRow>
    </SettingsSection>
  );
}
