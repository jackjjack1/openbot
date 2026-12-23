import { EMAIL_LIMITS, type EmailDetectResult, isEmailAddress } from "@openbot/contracts/ipc";
import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { Button, Spinner, Typography } from "heroui-native";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { EMAIL_ERROR_KEYS, EMAIL_PROVIDER_NAMES } from "@/features/email/accounts/email-account-text";
import {
  EmailAccountsNote,
  FormError,
  FormHint,
  useBackWhenFinished,
} from "@/features/email/accounts/email-accounts-parts";
import { useEmailToast } from "@/features/email/accounts/email-library";
import {
  DEFAULT_IMAP,
  DEFAULT_SMTP,
  type ServerDraft,
  ServerFields,
  serverDraft,
  serverOf,
} from "@/features/email/accounts/email-server-fields";
import { canConnectAccount, useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailHost } from "@/features/email/hooks/use-email-host";
import { refreshEmailOverview, useEmailOverview } from "@/features/email/hooks/use-email-overview";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";
import { ChevronDown, ChevronUp } from "@/shared/ui/icons";

export function EmailConnectScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const access = useEmailAccess(serverId);
  const overview = useEmailOverview(serverId);
  if (!access.canManage) return <EmailAccountsNote text={t("mobile.emailAccounts.connect.ask")} />;
  if (!access.available) return <EmailAccountsNote text={t("mobile.emailAccounts.offline")} />;
  if (!overview.data)
    return (
      <EmailAccountsNote text={t(overview.isError ? "mobile.email.page.failed" : "mobile.emailCompose.loading")} />
    );
  const blocked = canConnectAccount(access, overview.data.accounts.length)
    ? null
    : t(access.multipleAccounts ? "error.email.limit" : "mobile.email.unsupported");
  return <ConnectForm serverId={serverId} blocked={blocked} />;
}

function ConnectForm({ serverId, blocked }: { serverId: string; blocked: string | null }) {
  const { t, errorMessage } = useText();
  const host = useEmailHost(serverId);
  const queryClient = useQueryClient();
  const queryScope = useQueryScope();
  const toast = useEmailToast();
  const accent = String(useCSSVariable("--openbot-accent"));
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [imap, setImap] = useState<ServerDraft>(DEFAULT_IMAP);
  const [smtp, setSmtp] = useState<ServerDraft>(DEFAULT_SMTP);
  const [detected, setDetected] = useState<EmailDetectResult | null>(null);
  const [detectedFor, setDetectedFor] = useState("");
  const [detecting, setDetecting] = useState(false);
  const [serversOpen, setServersOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const detectRun = useRef("");
  const pending = useRef(false);

  const typed = address.trim();
  const ready = detectedFor !== "" && detectedFor === typed && !detecting;
  const oauthOnly = ready && detected?.auth === "oauth-only";
  const appPassword = ready && detected?.auth === "app-password";
  const imapServer = serverOf(imap);
  const smtpServer = serverOf(smtp);
  const canConnect =
    !blocked && host !== null && ready && !oauthOnly && password !== "" && imapServer !== null && smtpServer !== null;
  const provider = detected?.providerId ? EMAIL_PROVIDER_NAMES[detected.providerId] : undefined;
  const found =
    ready && detected?.imap && detected.smtp
      ? provider
        ? t("mobile.emailAccounts.connect.found", { provider })
        : t("mobile.emailAccounts.connect.foundServer")
      : null;
  const helpUrl = detected?.helpUrl ?? null;

  useDiscardGuard(!finished && (typed !== "" || password !== "" || checking), { busy: () => pending.current });
  useBackWhenFinished(finished);

  if (blocked && !checking && !finished) return <EmailAccountsNote text={blocked} />;

  async function detect() {
    if (!host || !isEmailAddress(typed) || typed === detectedFor) return;
    detectRun.current = typed;
    setDetectedFor(typed);
    setDetecting(true);
    setError(null);
    const result = await host.detect({ address: typed }).catch(() => null);
    if (detectRun.current !== typed) return;
    setDetecting(false);
    setDetected(result);
    setImap(result?.imap ? serverDraft(result.imap) : DEFAULT_IMAP);
    setSmtp(result?.smtp ? serverDraft(result.smtp) : DEFAULT_SMTP);
    if (!result?.imap || !result.smtp) setServersOpen(true);
  }

  async function connect() {
    if (!host || !canConnect || !imapServer || !smtpServer || pending.current) return;
    pending.current = true;
    setChecking(true);
    setError(null);
    try {
      const result = await host.addAccount({
        address: typed,
        name: "",
        username: username.trim() || typed,
        password,
        imap: imapServer,
        smtp: smtpServer,
      });
      if (!result.ok) {
        void haptics.notification("error");
        setError(
          result.error === "duplicate"
            ? t("mobile.emailAccounts.connect.taken", { address: typed })
            : t(EMAIL_ERROR_KEYS[result.error]),
        );
        return;
      }
      setPassword("");
      void haptics.notification("success");
      toast(t("mobile.emailAccounts.connect.connected", { address: result.account.address }));
      await refreshEmailOverview(queryClient, queryScope, serverId);
      setFinished(true);
    } catch (cause) {
      void haptics.notification("error");
      setError(errorMessage(cause, t("mobile.emailAccounts.connect.failed")));
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }

  function openHelp(url: string) {
    if (!/^https:/iu.test(url)) return;
    void Linking.openURL(url).catch(() => setError(t("mobile.emailAccounts.connect.linkFailed")));
  }

  const submit = () => {
    if (ready) void connect();
    else void detect();
  };

  return (
    <SettingsContent>
      <SheetSaveAction
        dirty={typed !== ""}
        canSave={ready ? canConnect && !finished : host !== null && isEmailAddress(typed) && !detecting}
        pending={checking || detecting}
        label={ready ? t("mobile.emailAccounts.connect.submit") : t("mobile.emailAccounts.connect.continue")}
        pendingLabel={
          checking ? t("mobile.emailAccounts.connect.checking") : t("mobile.emailAccounts.connect.detecting")
        }
        onSave={submit}
      />
      <Typography.Paragraph className="px-4 text-center text-grouped-secondary">
        {t("mobile.emailAccounts.connect.body")}
      </Typography.Paragraph>
      <View className="gap-3">
        <SheetFormField
          label={t("mobile.emailAccounts.connect.address")}
          placeholder={t("mobile.emailAccounts.connect.addressPlaceholder")}
          value={address}
          onChangeText={(value) => {
            setAddress(value);
            setError(null);
            if (detecting && value.trim() !== detectRun.current) {
              detectRun.current = "";
              setDetecting(false);
              setDetectedFor("");
            }
          }}
          editable={!checking}
          maxLength={EMAIL_LIMITS.address}
          inputMode="email"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType={ready ? "next" : "go"}
          onSubmitEditing={() => void detect()}
        />
        {detecting ? (
          <View className="flex-row items-center gap-2 px-4">
            <Spinner size="sm" />
            <Typography.Paragraph type="body-sm" className="text-grouped-secondary">
              {t("mobile.emailAccounts.connect.detecting")}
            </Typography.Paragraph>
          </View>
        ) : null}
        <FormHint text={found} />
        <FormHint text={ready && !oauthOnly && found === null ? t("mobile.emailAccounts.connect.notFound") : null} />
        <FormError error={oauthOnly ? t("error.email.oauthOnly") : null} />
      </View>
      {ready && !oauthOnly ? (
        <>
          <View className="gap-3">
            <SheetFormField
              label={
                appPassword ? t("mobile.emailAccounts.connect.appPassword") : t("mobile.emailAccounts.connect.password")
              }
              placeholder={
                appPassword
                  ? t("mobile.emailAccounts.connect.appPasswordPlaceholder")
                  : t("mobile.emailAccounts.connect.passwordPlaceholder")
              }
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setError(null);
              }}
              editable={!checking}
              maxLength={EMAIL_LIMITS.password}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={() => void connect()}
            />
            {appPassword ? (
              <View className="items-start gap-1 px-4">
                <Typography.Paragraph type="body-sm" className="text-grouped-secondary">
                  {t("mobile.emailAccounts.connect.appPasswordNeeded")}
                </Typography.Paragraph>
                {helpUrl ? (
                  <Button variant="ghost" size="sm" className="-ml-3" onPress={() => openHelp(helpUrl)}>
                    <Button.Label>{t("mobile.emailAccounts.connect.appPasswordLink")}</Button.Label>
                  </Button>
                ) : null}
              </View>
            ) : null}
          </View>
          <SettingsSection>
            <SettingsRow
              disclosure={false}
              expanded={serversOpen}
              trailing={serversOpen ? <ChevronUp size={18} color={accent} /> : <ChevronDown size={18} color={accent} />}
              onPress={() => setServersOpen((open) => !open)}
            >
              <Typography.Paragraph className="text-accent-text">
                {t("mobile.emailAccounts.connect.servers")}
              </Typography.Paragraph>
            </SettingsRow>
          </SettingsSection>
          {serversOpen ? (
            <>
              <SheetFormField
                label={t("mobile.emailAccounts.connect.username")}
                placeholder={typed}
                value={username}
                onChangeText={setUsername}
                editable={!checking}
                maxLength={EMAIL_LIMITS.username}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <ServerFields
                protocol="imap"
                value={imap}
                disabled={checking}
                onChange={(change) => setImap((current) => ({ ...current, ...change }))}
              />
              <ServerFields
                protocol="smtp"
                value={smtp}
                disabled={checking}
                onChange={(change) => setSmtp((current) => ({ ...current, ...change }))}
              />
            </>
          ) : null}
        </>
      ) : null}
      {checking ? (
        <View className="flex-row items-center gap-2 px-4">
          <Spinner size="sm" />
          <Typography.Paragraph type="body-sm" className="text-grouped-secondary">
            {t("mobile.emailAccounts.connect.checking")}
          </Typography.Paragraph>
        </View>
      ) : null}
      <FormError error={error} />
    </SettingsContent>
  );
}
