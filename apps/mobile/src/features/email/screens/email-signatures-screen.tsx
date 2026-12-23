import { EMAIL_TEMPLATE_LIMITS, type EmailSignature } from "@openbot/contracts/ipc";
import { router, useLocalSearchParams } from "expo-router";
import { Spinner, Typography } from "heroui-native";
import { EmailAccountsNote, FormError } from "@/features/email/accounts/email-accounts-parts";
import { EmailAddHeaderButton } from "@/features/email/accounts/email-add-header-button";
import { defaultSignatureId, useLibraryActions } from "@/features/email/accounts/email-library";
import { useEmailSheetPages } from "@/features/email/accounts/email-sheet-pages";
import {
  type LibraryRowAction,
  LibraryRowMenu,
  libraryRowAction,
  useLibraryRowActions,
} from "@/features/email/accounts/library-row-menu";
import { useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailOverview } from "@/features/email/hooks/use-email-overview";
import { useEmailTemplates } from "@/features/email/hooks/use-email-templates";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { useText } from "@/shared/lib/text";

export function EmailSignaturesScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const access = useEmailAccess(serverId);
  if (!access.available) return <EmailAccountsNote text={t("mobile.emailAccounts.offline")} />;
  if (!access.templates) return <EmailAccountsNote text={t("mobile.emailAccounts.templates.unsupported")} />;
  return <SignatureList serverId={serverId} />;
}

function SignatureList({ serverId }: { serverId: string }) {
  const { t } = useText();
  const { host, busy, error, confirmRemove, duplicate } = useLibraryActions(serverId, "signature");
  const pages = useEmailSheetPages();
  const { library, isPending, isError } = useEmailTemplates(serverId);
  const accounts = useEmailOverview(serverId).data?.accounts ?? [];
  const rowActions = useLibraryRowActions();
  const signatures = library.signatures;
  const full = signatures.length >= EMAIL_TEMPLATE_LIMITS.signatures;

  const openSignature = (signatureId?: string) =>
    router.push({ pathname: pages.signature, params: signatureId ? { serverId, signatureId } : { serverId } });

  const defaultsOf = (signature: EmailSignature) =>
    accounts.filter((account) => defaultSignatureId(library, account.id) === signature.id);

  const act = (signature: EmailSignature, action: LibraryRowAction) => {
    if (action === "duplicate") {
      if (!full) void duplicate(signature);
    } else confirmRemove(signature);
  };

  return (
    <SettingsContent>
      <EmailAddHeaderButton
        label={t("mobile.emailAccounts.signatures.new")}
        hidden={host === null}
        disabled={full || busy}
        onPress={() => openSignature()}
      />
      <SettingsSection
        title={t("mobile.emailAccounts.signatures.mine")}
        footer={full ? t("mobile.emailAccounts.signatures.full") : undefined}
      >
        {signatures.length === 0 ? (
          <SettingsRow>
            {isPending ? (
              <Spinner size="sm" />
            ) : (
              <Typography.Paragraph className="text-grouped-secondary">
                {isError ? t("mobile.emailAccounts.templates.loadFailed") : t("mobile.emailAccounts.signatures.empty")}
              </Typography.Paragraph>
            )}
          </SettingsRow>
        ) : null}
        {signatures.map((signature) => {
          const defaults = defaultsOf(signature);
          return (
            <SettingsRow
              key={signature.id}
              supportingText={
                defaults.length > 0
                  ? defaults
                      .map((account) => t("mobile.emailAccounts.signatures.defaultFor", { address: account.address }))
                      .join("\n")
                  : undefined
              }
              accessibilityActions={rowActions}
              onAccessibilityAction={(event) => {
                const action = libraryRowAction(event.nativeEvent.actionName);
                if (action) act(signature, action);
              }}
              trailing={
                <LibraryRowMenu
                  name={signature.name}
                  full={full}
                  disabled={busy || host === null}
                  onAction={(action) => act(signature, action)}
                />
              }
              onPress={() => openSignature(signature.id)}
            >
              <Typography.Paragraph numberOfLines={1}>{signature.name}</Typography.Paragraph>
            </SettingsRow>
          );
        })}
      </SettingsSection>
      <FormError error={error} />
    </SettingsContent>
  );
}
