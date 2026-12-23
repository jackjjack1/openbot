import {
  EMAIL_LIMITS,
  type EmailAccount,
  type EmailAccountPatch,
  emailDomainOf,
  isEmailAddress,
} from "@openbot/contracts/ipc";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, Spinner, Typography } from "heroui-native";
import { useRef, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { EMAIL_ERROR_KEYS } from "@/features/email/accounts/email-account-text";
import { EmailAccountsNote, FormError, useBackWhenFinished } from "@/features/email/accounts/email-accounts-parts";
import { useEmailToast } from "@/features/email/accounts/email-library";
import { useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailHost } from "@/features/email/hooks/use-email-host";
import { refreshEmailOverview, useEmailOverview } from "@/features/email/hooks/use-email-overview";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsSwitch } from "@/features/settings/components/settings-controls";
import { RowIcon } from "@/features/settings/components/settings-row-icon";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { haptics } from "@/shared/lib/haptics";
import { currentText, useText } from "@/shared/lib/text";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";
import { Trash2, X } from "@/shared/ui/icons";

interface AccountDraft {
  name: string;
  aliases: string[];
  catchAll: boolean;
}

function draftOf(account: EmailAccount): AccountDraft {
  return { name: account.name, aliases: [...account.aliases], catchAll: account.catchAll };
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function sameAliases(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((alias, index) => alias === right[index]);
}

export function EmailAccountScreen() {
  const { t } = useText();
  const { serverId, accountId } = useLocalSearchParams<{ serverId: string; accountId: string }>();
  const access = useEmailAccess(serverId);
  const overview = useEmailOverview(serverId, { enabled: access.canManage });
  const found = overview.data?.accounts.find((entry) => entry.id === accountId);
  const [kept, setKept] = useState<EmailAccount | null>(null);
  if (found && found !== kept) setKept(found);
  const account = found ?? kept;
  if (!access.canManage) return <EmailAccountsNote text={t("mobile.emailAccounts.account.adminOnly")} />;
  if (!access.available) return <EmailAccountsNote text={t("mobile.emailAccounts.offline")} />;
  if (account) return <AccountForm key={account.id} serverId={serverId} account={account} />;
  if (overview.isError) return <EmailAccountsNote text={t("mobile.emailAccounts.account.loadFailed")} />;
  if (overview.isPending)
    return (
      <SettingsContent>
        <Spinner className="self-center" />
      </SettingsContent>
    );
  return <EmailAccountsNote text={t("mobile.emailAccounts.account.missing")} />;
}

function AccountForm({ serverId, account }: { serverId: string; account: EmailAccount }) {
  const { t, errorMessage } = useText();
  const { theme } = useUniwind();
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  const host = useEmailHost(serverId);
  const queryClient = useQueryClient();
  const queryScope = useQueryScope();
  const toast = useEmailToast();
  const [baseline, setBaseline] = useState<AccountDraft>(() => draftOf(account));
  const [draft, setDraft] = useState<AccountDraft>(baseline);
  const [candidate, setCandidate] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const domain = emailDomainOf(account.address);

  const alias = candidate.trim();
  const aliasTaken = [account.address, ...draft.aliases].some((entry) => sameAddress(entry, alias));
  const aliasFull = draft.aliases.length >= EMAIL_LIMITS.aliases;
  const aliasProblem =
    alias === ""
      ? null
      : !isEmailAddress(alias)
        ? t("mobile.emailAccounts.account.aliasInvalid")
        : aliasTaken
          ? t("mobile.emailAccounts.account.aliasTaken", { address: alias })
          : aliasFull
            ? t("mobile.emailAccounts.account.aliasLimit")
            : null;
  const nameChanged = draft.name.trim() !== baseline.name;
  const aliasesChanged = !sameAliases(draft.aliases, baseline.aliases) || draft.catchAll !== baseline.catchAll;
  const dirty = nameChanged || aliasesChanged || alias !== "";
  const busy = saving || removing;

  useDiscardGuard(!finished && (dirty || busy), { busy: () => pending.current });
  useBackWhenFinished(finished);

  function addAlias() {
    if (alias === "" || aliasProblem !== null) return;
    setDraft((current) => ({ ...current, aliases: [...current.aliases, alias] }));
    setCandidate("");
  }

  function removeAlias(entry: string) {
    void haptics.impact("soft");
    setDraft((current) => ({ ...current, aliases: current.aliases.filter((item) => item !== entry) }));
  }

  async function save() {
    if (!host || pending.current || aliasProblem !== null) return;
    const aliases = alias === "" ? draft.aliases : [...draft.aliases, alias];
    const name = draft.name.trim();
    const aliasPatch = !sameAliases(aliases, baseline.aliases) || draft.catchAll !== baseline.catchAll;
    const patch: EmailAccountPatch = {
      accountId: account.id,
      ...(name !== baseline.name ? { name } : {}),
      ...(aliasPatch ? { aliases, catchAll: draft.catchAll } : {}),
    };
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await host.updateAccount(patch);
      if (!result.ok) {
        void haptics.notification("error");
        setError(t(EMAIL_ERROR_KEYS[result.error]));
        return;
      }
      const saved = draftOf(result.account);
      setBaseline(saved);
      setDraft(saved);
      setCandidate("");
      void haptics.notification("success");
      toast(t("mobile.emailAccounts.account.saved", { address: result.account.address }));
      void refreshEmailOverview(queryClient, queryScope, serverId);
    } catch (cause) {
      void haptics.notification("error");
      setError(errorMessage(cause, t("mobile.emailAccounts.failed")));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  async function removeAccount() {
    const text = currentText();
    if (!host || pending.current) return;
    pending.current = true;
    setRemoving(true);
    setError(null);
    try {
      const result = await host.removeAccount({ accountId: account.id });
      if (!result.ok) {
        void haptics.notification("error");
        setError(text.t(EMAIL_ERROR_KEYS[result.error]));
        return;
      }
      void haptics.notification("success");
      toast(text.t("mobile.emailAccounts.account.removed", { address: account.address }), {
        variant: "default",
        description: text.t("mobile.emailAccounts.account.removedHint"),
      });
      setFinished(true);
      void refreshEmailOverview(queryClient, queryScope, serverId);
    } catch (cause) {
      void haptics.notification("error");
      setError(text.errorMessage(cause, text.t("mobile.emailAccounts.failed")));
    } finally {
      pending.current = false;
      setRemoving(false);
    }
  }

  function confirmRemove() {
    void haptics.notification("warning");
    Alert.alert(
      t("mobile.emailAccounts.account.removeTitle", { address: account.address }),
      t("mobile.emailAccounts.account.removeBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("mobile.emailAccounts.account.remove"),
          style: "destructive",
          onPress: () => void removeAccount(),
        },
      ],
    );
  }

  return (
    <SettingsContent>
      <Stack.Screen options={{ title: account.address }} />
      <SheetSaveAction
        dirty={dirty}
        canSave={host !== null && aliasProblem === null && !finished}
        pending={saving}
        label={t("mobile.emailAccounts.account.save")}
        onSave={() => void save()}
      />
      <SheetFormField
        label={t("mobile.emailAccounts.account.name")}
        placeholder={t("mobile.emailAccounts.account.namePlaceholder")}
        hint={t("mobile.emailAccounts.account.nameHint", { address: account.address })}
        value={draft.name}
        onChangeText={(name) => setDraft((current) => ({ ...current, name }))}
        editable={!busy}
        maxLength={EMAIL_LIMITS.name}
        returnKeyType="done"
      />
      <View className="gap-3">
        <Typography type="body-xs" className="px-4 text-grouped-secondary">
          {t("mobile.emailAccounts.account.aliases")}
        </Typography>
        {draft.aliases.length > 0 ? (
          <SettingsSection>
            {draft.aliases.map((entry) => (
              <SettingsRow
                key={entry}
                trailing={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("mobile.emailAccounts.account.removeAlias", { address: entry })}
                    disabled={busy}
                    hitSlop={8}
                    onPress={() => removeAlias(entry)}
                    className="size-8 items-center justify-center"
                  >
                    <X size={18} color={muted} />
                  </Pressable>
                }
              >
                <Typography.Paragraph numberOfLines={1}>{entry}</Typography.Paragraph>
              </SettingsRow>
            ))}
          </SettingsSection>
        ) : null}
        <SheetFormField
          label={t("mobile.emailAccounts.account.newAlias")}
          hideLabel
          placeholder={t("mobile.emailAccounts.account.aliasPlaceholder", { domain })}
          value={candidate}
          onChangeText={setCandidate}
          editable={!busy && !aliasFull}
          maxLength={EMAIL_LIMITS.address}
          inputMode="email"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={addAlias}
          error={aliasProblem ?? undefined}
          trailing={
            <Button
              variant="ghost"
              size="sm"
              className="mr-1"
              isDisabled={busy || alias === "" || aliasProblem !== null}
              onPress={addAlias}
            >
              <Button.Label>{t("mobile.emailAccounts.account.addAlias")}</Button.Label>
            </Button>
          }
        />
      </View>
      <SettingsSection footer={t("mobile.emailAccounts.account.aliasesFooter")}>
        <SettingsRow>
          <SettingsSwitch
            value={draft.catchAll}
            disabled={busy}
            label={t("mobile.emailAccounts.account.catchAll", { domain })}
            dark={theme === "dark"}
            onValueChange={(catchAll) => setDraft((current) => ({ ...current, catchAll }))}
          />
        </SettingsRow>
      </SettingsSection>
      <FormError error={error} />
      <SettingsSection>
        <SettingsRow
          leading={removing ? <Spinner size="sm" /> : <RowIcon icon={Trash2} tone="danger" />}
          disclosure={false}
          disabled={busy || host === null}
          onPress={confirmRemove}
        >
          <Typography.Paragraph className="text-danger-text">
            {t("mobile.emailAccounts.account.remove")}
          </Typography.Paragraph>
        </SettingsRow>
      </SettingsSection>
    </SettingsContent>
  );
}
