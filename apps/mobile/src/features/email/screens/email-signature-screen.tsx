import {
  EMAIL_TEMPLATE_LIMITS,
  type EmailAccount,
  type EmailSignature,
  type EmailTemplateLibrary,
} from "@openbot/contracts/ipc";
import { Stack, useLocalSearchParams } from "expo-router";
import { Spinner, Typography } from "heroui-native";
import { useState } from "react";
import { useUniwind } from "uniwind";
import { EMAIL_ERROR_KEYS } from "@/features/email/accounts/email-account-text";
import { EmailAccountsNote, FormError, useBackWhenFinished } from "@/features/email/accounts/email-accounts-parts";
import {
  defaultSignatureId,
  useLibraryActions,
  withDefaultSignature,
  withSignature,
} from "@/features/email/accounts/email-library";
import { useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailOverview } from "@/features/email/hooks/use-email-overview";
import { useEmailTemplates } from "@/features/email/hooks/use-email-templates";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsSwitch } from "@/features/settings/components/settings-controls";
import { RowIcon } from "@/features/settings/components/settings-row-icon";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";
import { Trash2 } from "@/shared/ui/icons";

interface SignatureDraft {
  id: string | null;
  name: string;
  text: string;
  defaultFor: string[];
}

function draftOf(
  signature: EmailSignature,
  library: EmailTemplateLibrary,
  accounts: readonly EmailAccount[],
): SignatureDraft {
  return {
    id: signature.id,
    name: signature.name,
    text: signature.text,
    defaultFor: accounts
      .filter((account) => defaultSignatureId(library, account.id) === signature.id)
      .map((account) => account.id),
  };
}

function sameDraft(left: SignatureDraft, right: SignatureDraft): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

const BLANK_DRAFT: SignatureDraft = { id: null, name: "", text: "", defaultFor: [] };

export function EmailSignatureScreen() {
  const { t } = useText();
  const { serverId, signatureId } = useLocalSearchParams<{ serverId: string; signatureId?: string }>();
  const access = useEmailAccess(serverId);
  const { library, isPending, isError } = useEmailTemplates(serverId);
  const overview = useEmailOverview(serverId);
  const accounts = overview.data?.accounts ?? [];
  const found = signatureId ? library.signatures.find((entry) => entry.id === signatureId) : undefined;
  const [kept, setKept] = useState<EmailSignature | null>(null);
  if (found && found !== kept) setKept(found);
  const signature = found ?? kept;
  if (!access.available) return <EmailAccountsNote text={t("mobile.emailAccounts.offline")} />;
  if (!access.templates) return <EmailAccountsNote text={t("mobile.emailAccounts.templates.unsupported")} />;
  if (overview.isPending)
    return (
      <SettingsContent>
        <Spinner className="self-center" />
      </SettingsContent>
    );
  if (!signatureId) return <SignatureForm key="new" serverId={serverId} accounts={accounts} initial={BLANK_DRAFT} />;
  if (signature)
    return (
      <SignatureForm
        key={signature.id}
        serverId={serverId}
        accounts={accounts}
        initial={draftOf(signature, library, accounts)}
      />
    );
  if (isError) return <EmailAccountsNote text={t("mobile.emailAccounts.templates.loadFailed")} />;
  if (isPending)
    return (
      <SettingsContent>
        <Spinner className="self-center" />
      </SettingsContent>
    );
  return <EmailAccountsNote text={t("mobile.emailAccounts.signature.missing")} />;
}

function SignatureForm({
  serverId,
  accounts,
  initial,
}: {
  serverId: string;
  accounts: readonly EmailAccount[];
  initial: SignatureDraft;
}) {
  const { t, errorMessage } = useText();
  const { theme } = useUniwind();
  const {
    host,
    updateLibrary,
    toast,
    pending,
    busy: removing,
    error,
    setError,
    confirmRemove,
  } = useLibraryActions(serverId, "signature");
  const { library } = useEmailTemplates(serverId);
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [finished, setFinished] = useState(false);

  const isNew = draft.id === null;
  const changed = !sameDraft(draft, baseline);
  const valid = draft.name.trim().length > 0;
  const full = isNew && library.signatures.length >= EMAIL_TEMPLATE_LIMITS.signatures;
  const busy = saving || removing;
  const change = (patch: Partial<SignatureDraft>) => setDraft((current) => ({ ...current, ...patch }));

  useDiscardGuard(!finished && (changed || busy), { busy: () => pending.current });
  useBackWhenFinished(finished);

  const setDefault = (accountId: string, on: boolean) => {
    const others = draft.defaultFor.filter((id) => id !== accountId);
    const wanted = on ? [...others, accountId] : others;
    change({ defaultFor: accounts.flatMap((account) => (wanted.includes(account.id) ? [account.id] : [])) });
  };

  async function applyDefaults(id: string, defaultFor: readonly string[]): Promise<string | null> {
    if (!host) return null;
    for (const account of accounts) {
      const wanted = defaultFor.includes(account.id);
      if ((defaultSignatureId(library, account.id) === id) === wanted) continue;
      const signatureId = wanted ? id : null;
      const result = await host.setDefaultSignature({ accountId: account.id, signatureId });
      if (!result.ok) return t(EMAIL_ERROR_KEYS[result.error]);
      updateLibrary(withDefaultSignature(account.id, signatureId));
    }
    return null;
  }

  async function save() {
    if (!host || !valid || full || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await host.saveSignature({ id: draft.id, name: draft.name.trim(), text: draft.text.trim() });
      if (!result.ok) {
        void haptics.notification("error");
        setError(t(EMAIL_ERROR_KEYS[result.error]));
        return;
      }
      updateLibrary(withSignature(result.signature));
      const defaultsError = await applyDefaults(result.signature.id, draft.defaultFor);
      const saved: SignatureDraft = {
        id: result.signature.id,
        name: result.signature.name,
        text: result.signature.text,
        defaultFor: [...draft.defaultFor],
      };
      if (defaultsError) {
        void haptics.notification("error");
        setError(defaultsError);
        setBaseline({ ...saved, defaultFor: baseline.defaultFor });
        setDraft(saved);
        return;
      }
      void haptics.notification("success");
      toast(t("mobile.emailAccounts.templates.saved", { name: result.signature.name }));
      if (isNew) {
        setFinished(true);
      } else {
        setBaseline(saved);
        setDraft(saved);
      }
    } catch (cause) {
      void haptics.notification("error");
      setError(errorMessage(cause, t("mobile.emailAccounts.signature.saveFailed")));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <SettingsContent>
      <Stack.Screen options={{ title: baseline.name.trim() || t("mobile.emailAccounts.signatures.new") }} />
      <SheetSaveAction
        dirty={changed}
        canSave={host !== null && valid && !full && !finished}
        pending={saving}
        label={isNew ? t("mobile.emailAccounts.signature.create") : t("mobile.emailAccounts.signature.save")}
        onSave={() => void save()}
      />
      <SheetFormField
        label={t("mobile.emailAccounts.signature.name")}
        placeholder={t("mobile.emailAccounts.signature.namePlaceholder")}
        value={draft.name}
        onChangeText={(name) => change({ name })}
        editable={!busy}
        maxLength={EMAIL_TEMPLATE_LIMITS.name}
        autoFocus={isNew}
        returnKeyType="done"
      />
      <SheetFormField
        label={t("mobile.emailAccounts.signature.text")}
        placeholder={t("mobile.emailAccounts.signature.textPlaceholder")}
        value={draft.text}
        onChangeText={(text) => change({ text })}
        editable={!busy}
        maxLength={EMAIL_TEMPLATE_LIMITS.signature}
        multiline
      />
      {accounts.length > 0 ? (
        <SettingsSection>
          {accounts.map((account) => (
            <SettingsRow key={account.id}>
              <SettingsSwitch
                value={draft.defaultFor.includes(account.id)}
                disabled={busy}
                label={t("mobile.emailAccounts.signature.useDefault", { address: account.address })}
                dark={theme === "dark"}
                onValueChange={(on) => setDefault(account.id, on)}
              />
            </SettingsRow>
          ))}
        </SettingsSection>
      ) : null}
      <FormError error={full ? t("mobile.emailAccounts.signatures.full") : error} />
      {isNew ? null : (
        <SettingsSection>
          <SettingsRow
            leading={removing ? <Spinner size="sm" /> : <RowIcon icon={Trash2} tone="danger" />}
            disclosure={false}
            disabled={busy || host === null}
            onPress={() => confirmRemove(baseline, () => setFinished(true))}
          >
            <Typography.Paragraph className="text-danger-text">
              {t("mobile.emailAccounts.signature.delete")}
            </Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      )}
    </SettingsContent>
  );
}
