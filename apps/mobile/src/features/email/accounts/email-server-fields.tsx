import { EMAIL_LIMITS, EMAIL_SECURITY, type EmailSecurity, type EmailServer } from "@openbot/contracts/ipc";
import { Typography } from "heroui-native";
import { View } from "react-native";
import { useUniwind } from "uniwind";
import { SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsPicker } from "@/features/settings/components/settings-controls";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { useText } from "@/shared/lib/text";
import { EMAIL_SECURITY_KEYS } from "./email-account-text";

export interface ServerDraft {
  host: string;
  port: string;
  security: EmailSecurity;
}

export const DEFAULT_IMAP: ServerDraft = { host: "", port: "993", security: "tls" };
export const DEFAULT_SMTP: ServerDraft = { host: "", port: "465", security: "tls" };

export function serverDraft(server: EmailServer): ServerDraft {
  return { host: server.host, port: String(server.port), security: server.security };
}

export function serverOf(draft: ServerDraft): EmailServer | null {
  const host = draft.host.trim();
  const port = Number(draft.port.trim());
  if (host === "" || !Number.isInteger(port) || port < 1 || port > EMAIL_LIMITS.port) return null;
  return { host, port, security: draft.security };
}

type ServerProtocol = "imap" | "smtp";

const EXAMPLE_PORTS: Record<ServerProtocol, Record<EmailSecurity, string>> = {
  imap: { tls: "993", starttls: "143" },
  smtp: { tls: "465", starttls: "587" },
};

export function ServerFields({
  protocol,
  value,
  disabled,
  onChange,
}: {
  protocol: ServerProtocol;
  value: ServerDraft;
  disabled: boolean;
  onChange: (change: Partial<ServerDraft>) => void;
}) {
  const { t } = useText();
  const { theme } = useUniwind();
  const imap = protocol === "imap";
  return (
    <View className="gap-3">
      <Typography type="body-xs" className="px-4 text-grouped-secondary">
        {imap ? t("mobile.emailAccounts.connect.imap") : t("mobile.emailAccounts.connect.smtp")}
      </Typography>
      <SheetFormField
        label={imap ? t("mobile.emailAccounts.connect.imapHost") : t("mobile.emailAccounts.connect.smtpHost")}
        placeholder={
          imap
            ? t("mobile.emailAccounts.connect.imapHostPlaceholder")
            : t("mobile.emailAccounts.connect.smtpHostPlaceholder")
        }
        value={value.host}
        onChangeText={(host) => onChange({ host })}
        editable={!disabled}
        maxLength={EMAIL_LIMITS.host}
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="url"
      />
      <SheetFormField
        label={t("mobile.emailAccounts.connect.port")}
        placeholder={EXAMPLE_PORTS[protocol][value.security]}
        value={value.port}
        onChangeText={(port) => onChange({ port: port.replace(/\D/gu, "") })}
        editable={!disabled}
        maxLength={5}
        inputMode="numeric"
      />
      <SettingsSection>
        <SettingsRow
          trailing={
            <SettingsPicker<EmailSecurity>
              value={value.security}
              options={EMAIL_SECURITY.map((security) => ({ value: security, label: t(EMAIL_SECURITY_KEYS[security]) }))}
              enabled={!disabled}
              dark={theme === "dark"}
              label={t("mobile.emailAccounts.connect.security")}
              onChange={(security) => {
                if (security !== value.security) onChange({ security });
              }}
            />
          }
        >
          <Typography.Paragraph>{t("mobile.emailAccounts.connect.security")}</Typography.Paragraph>
        </SettingsRow>
      </SettingsSection>
    </View>
  );
}
