import {
  EMAIL_TEMPLATE_DEFAULT_COLOR,
  EMAIL_TEMPLATE_DESIGNS,
  EMAIL_TEMPLATE_LIMITS,
  type EmailTemplate,
} from "@openbot/contracts/ipc";
import { router, useLocalSearchParams } from "expo-router";
import { Spinner, Typography } from "heroui-native";
import { EMAIL_DESIGN_KEYS } from "@/features/email/accounts/email-account-text";
import { ColorChip, EmailAccountsNote, FormError } from "@/features/email/accounts/email-accounts-parts";
import { EmailAddHeaderButton } from "@/features/email/accounts/email-add-header-button";
import { useLibraryActions } from "@/features/email/accounts/email-library";
import { useEmailSheetPages } from "@/features/email/accounts/email-sheet-pages";
import {
  type LibraryRowAction,
  LibraryRowMenu,
  libraryRowAction,
  useLibraryRowActions,
} from "@/features/email/accounts/library-row-menu";
import { useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailTemplates } from "@/features/email/hooks/use-email-templates";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { useText } from "@/shared/lib/text";

export function EmailTemplatesScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const access = useEmailAccess(serverId);
  if (!access.available) return <EmailAccountsNote text={t("mobile.emailAccounts.offline")} />;
  if (!access.templates) return <EmailAccountsNote text={t("mobile.emailAccounts.templates.unsupported")} />;
  return <TemplateList serverId={serverId} />;
}

function TemplateList({ serverId }: { serverId: string }) {
  const { t } = useText();
  const { host, busy, error, confirmRemove, duplicate } = useLibraryActions(serverId, "template");
  const pages = useEmailSheetPages();
  const { library, isPending, isError } = useEmailTemplates(serverId);
  const rowActions = useLibraryRowActions();
  const templates = library.templates;
  const full = templates.length >= EMAIL_TEMPLATE_LIMITS.templates;

  const openTemplate = (templateId: string) =>
    router.push({ pathname: pages.template, params: { serverId, templateId } });
  const openDesign = (design: string) => router.push({ pathname: pages.template, params: { serverId, design } });

  const act = (template: EmailTemplate, action: LibraryRowAction) => {
    if (action === "duplicate") {
      if (!full) void duplicate(template);
    } else confirmRemove(template);
  };

  return (
    <SettingsContent>
      <EmailAddHeaderButton
        label={t("mobile.emailAccounts.templates.new")}
        hidden={host === null}
        disabled={full || busy}
        onPress={() => openDesign("card")}
      />
      <SettingsSection
        title={t("mobile.emailAccounts.templates.mine")}
        footer={full ? t("mobile.emailAccounts.templates.full") : undefined}
      >
        {templates.length === 0 ? (
          <SettingsRow>
            {isPending ? (
              <Spinner size="sm" />
            ) : (
              <Typography.Paragraph className="text-grouped-secondary">
                {isError ? t("mobile.emailAccounts.templates.loadFailed") : t("mobile.emailAccounts.templates.empty")}
              </Typography.Paragraph>
            )}
          </SettingsRow>
        ) : null}
        {templates.map((template) => {
          const design = t(EMAIL_DESIGN_KEYS[template.design]);
          return (
            <SettingsRow
              key={template.id}
              leading={<ColorChip color={template.color} />}
              supportingText={
                template.subject.trim() === ""
                  ? design
                  : t("mobile.emailAccounts.templates.summary", { design, subject: template.subject })
              }
              accessibilityActions={rowActions}
              onAccessibilityAction={(event) => {
                const action = libraryRowAction(event.nativeEvent.actionName);
                if (action) act(template, action);
              }}
              trailing={
                <LibraryRowMenu
                  name={template.name}
                  full={full}
                  disabled={busy || host === null}
                  onAction={(action) => act(template, action)}
                />
              }
              onPress={() => openTemplate(template.id)}
            >
              <Typography.Paragraph numberOfLines={1}>{template.name}</Typography.Paragraph>
            </SettingsRow>
          );
        })}
      </SettingsSection>
      <SettingsSection title={t("mobile.emailAccounts.templates.designs")}>
        {EMAIL_TEMPLATE_DESIGNS.map((design) => (
          <SettingsRow
            key={design}
            leading={<ColorChip color={EMAIL_TEMPLATE_DEFAULT_COLOR} />}
            value={t("mobile.emailAccounts.templates.customize")}
            disabled={full || busy || host === null}
            onPress={() => openDesign(design)}
          >
            <Typography.Paragraph>{t(EMAIL_DESIGN_KEYS[design])}</Typography.Paragraph>
          </SettingsRow>
        ))}
      </SettingsSection>
      <FormError error={error} />
    </SettingsContent>
  );
}
