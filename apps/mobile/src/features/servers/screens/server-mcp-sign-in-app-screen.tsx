import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { McpSignInAppState } from "@openbot/contracts/ipc";
import { router, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { copyValue } from "@/features/servers/components/openbot-mcp-parts";
import { PasteButton } from "@/features/servers/components/paste-button";
import { ServerLoadFailedView } from "@/features/servers/components/server-load-failed-view";
import { ServerUnavailablePage } from "@/features/servers/components/server-unavailable-page";
import { useLockedMutation } from "@/features/servers/model/use-locked-action";
import { useMcpSignInApp } from "@/features/servers/model/use-mcp-sign-in-app";
import {
  SettingsContent,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/features/settings/components/settings-content";
import { RowIcon } from "@/features/settings/components/settings-row-icon";
import { useMobileWorkspaceActions } from "@/features/workspace/context/mobile-workspace-context";
import { SaveError } from "@/shared/components/save-error";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { showConfirmSheet } from "@/shared/lib/state-feedback";
import { useText } from "@/shared/lib/text";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";
import { Copy, Trash2 } from "@/shared/ui/icons";

export function ServerMcpSignInAppScreen() {
  const { t } = useText();
  const { serverId, mcpServerId } = useLocalSearchParams<{ serverId: string; mcpServerId: string }>();
  const { available, loaded, setChanged } = useMcpSignInApp(serverId, mcpServerId);
  if (!available)
    return (
      <ServerUnavailablePage
        serverId={serverId}
        permits={(checks) => checks.canSetMcpSignInApp(serverId)}
        needed="member"
      />
    );
  if (!loaded.data)
    return (
      <SettingsContent>
        {loaded.isError ? (
          <ServerLoadFailedView
            title={t("mobile.server.mcp.signInApp.loadFailed")}
            error={loaded.error}
            retrying={loaded.isFetching}
            onRetry={() => void loaded.refetch()}
          />
        ) : (
          <SettingsNote>{t("common.loading")}</SettingsNote>
        )}
      </SettingsContent>
    );
  return <SignInAppForm serverId={serverId} mcpServerId={mcpServerId} stored={loaded.data} onChanged={setChanged} />;
}

function SignInAppForm({
  serverId,
  mcpServerId,
  stored,
  onChanged,
}: {
  serverId: string;
  mcpServerId: string;
  stored: McpSignInAppState;
  onChanged: (state: McpSignInAppState) => Promise<void>;
}) {
  const { t, errorMessage } = useText();
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  const { saveMcpSignInApp, removeMcpSignInApp } = useMobileWorkspaceActions();
  const { action, perform } = useLockedMutation();
  const { app, redirectUrl } = stored;
  const [clientIdDraft, setClientId] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState("");
  const [clearSecret, setClearSecret] = useState(false);
  const [scopeDraft, setScope] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const clientId = clientIdDraft ?? app?.clientId ?? "";
  const scope = scopeDraft ?? app?.scope ?? "";
  const pending = action.isPending;
  const dirty =
    clientId.trim() !== (app?.clientId ?? "") ||
    scope.trim() !== (app?.scope ?? "") ||
    clientSecret.trim() !== "" ||
    clearSecret;

  useEffect(() => {
    if (leaving) router.back();
  }, [leaving]);
  useDiscardGuard((dirty || pending) && !leaving, { busy: () => pending });

  function change(operation: () => Promise<McpSignInAppState>) {
    void perform(async () => onChanged(await operation())).then((done) => {
      if (done) setLeaving(true);
    });
  }

  function editSecret(value: string) {
    setClientSecret(value);
    setClearSecret(false);
  }

  const secretHint = clearSecret
    ? "mobile.server.mcp.signInApp.clientSecretRemoved"
    : app?.secretSaved
      ? "mobile.server.mcp.signInApp.clientSecretSaved"
      : "mobile.server.mcp.signInApp.clientSecretHint";

  return (
    <SettingsContent>
      <SheetSaveAction
        dirty={dirty && !leaving}
        canSave={clientId.trim().length > 0}
        pending={pending}
        label={t("mobile.server.mcp.signInApp.save")}
        onSave={() =>
          change(() =>
            saveMcpSignInApp(
              {
                mcpServerId,
                clientId: clientId.trim(),
                clientSecret: clearSecret ? "" : clientSecret.trim() || null,
                scope: scope.trim(),
              },
              serverId,
            ),
          )
        }
      />
      <SettingsNote>{t("mobile.server.mcp.signInApp.description")}</SettingsNote>
      <SettingsSection
        title={t("mobile.server.mcp.signInApp.callbackUrl")}
        footer={redirectUrl ? t("mobile.server.mcp.signInApp.callbackUrlHint") : undefined}
      >
        {redirectUrl ? (
          <SettingsRow
            disclosure={false}
            accessibilityLabel={t("mobile.server.mcp.signInApp.copyCallbackUrl")}
            trailing={<Copy size={18} color={muted} />}
            onPress={() => copyValue(redirectUrl)}
          >
            <Typography.Paragraph>{redirectUrl}</Typography.Paragraph>
          </SettingsRow>
        ) : (
          <SettingsRow disclosure={false}>
            <Typography.Paragraph className="text-grouped-secondary">
              {t("mobile.server.mcp.signInApp.callbackUrlUnavailable")}
            </Typography.Paragraph>
          </SettingsRow>
        )}
      </SettingsSection>
      <View className="gap-5">
        <SheetFormField
          label={t("mobile.server.mcp.signInApp.clientId")}
          isRequired
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={INPUT_LIMITS.mcpClientId}
          editable={!pending}
          trailing={<PasteButton disabled={pending} onPaste={setClientId} />}
          value={clientId}
          onChangeText={setClientId}
        />
        <SheetFormField
          label={t("mobile.server.mcp.signInApp.clientSecret")}
          hint={t(secretHint)}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          maxLength={INPUT_LIMITS.mcpClientSecret}
          editable={!pending}
          trailing={<PasteButton disabled={pending} onPaste={editSecret} />}
          value={clientSecret}
          onChangeText={editSecret}
        />
        {app?.secretSaved && !clearSecret ? (
          <SettingsSection>
            <SettingsRow
              disclosure={false}
              disabled={pending}
              onPress={() => {
                setClearSecret(true);
                setClientSecret("");
              }}
            >
              <Typography.Paragraph className="text-danger-text">
                {t("mobile.server.mcp.signInApp.removeClientSecret")}
              </Typography.Paragraph>
            </SettingsRow>
          </SettingsSection>
        ) : null}
        <SheetFormField
          label={t("mobile.server.mcp.signInApp.scopes")}
          hint={t("mobile.server.mcp.signInApp.scopesHint")}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={INPUT_LIMITS.mcpScope}
          editable={!pending}
          value={scope}
          onChangeText={setScope}
        />
      </View>
      <SaveError
        error={action.error ? errorMessage(action.error, t("mobile.server.mcp.saveFailed")) : null}
        cause={action.error}
        className="-mt-4 px-4"
      />
      {app ? (
        <SettingsSection>
          <SettingsRow
            disclosure={false}
            disabled={pending}
            leading={<RowIcon icon={Trash2} tone="danger" />}
            onPress={() =>
              showConfirmSheet(
                t("mobile.server.mcp.signInApp.removeTitle"),
                t("mobile.server.mcp.signInApp.removeBody"),
                [
                  { text: t("common.cancel"), style: "cancel" },
                  {
                    text: t("mobile.server.mcp.signInApp.remove"),
                    style: "destructive",
                    onPress: () => change(() => removeMcpSignInApp(mcpServerId, serverId)),
                  },
                ],
              )
            }
          >
            <Typography.Paragraph className="text-danger-text">
              {t("mobile.server.mcp.signInApp.remove")}
            </Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      ) : null}
    </SettingsContent>
  );
}
