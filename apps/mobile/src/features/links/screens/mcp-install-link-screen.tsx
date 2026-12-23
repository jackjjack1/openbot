import { router, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { SettingsContent, SettingsNote, SettingsSection } from "@/features/settings/components/settings-content";
import { useMobileWorkspace } from "@/features/workspace/context/mobile-workspace-context";
import type { MobileServer } from "@/features/workspace/model/workspace-types";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { Check } from "@/shared/ui/icons";
import { forgetIncomingLink, readIncomingLink } from "../model/incoming-links";

export function McpInstallLinkScreen() {
  const { request } = useLocalSearchParams<{ request?: string }>();
  return <McpInstallLink key={request ?? "invalid"} request={request} />;
}

function McpInstallLink({ request }: { request?: string }) {
  const { t } = useText();
  const workspace = useMobileWorkspace();
  const [link] = useState(() => readIncomingLink(request));
  useEffect(() => {
    forgetIncomingLink(request);
  }, [request]);
  const server = link.kind === "mcpInstall" && link.request.status === "ready" ? link.request.server : null;
  const eligible = workspace.servers.filter((item) => workspace.canManageMcpServers(item.id));
  const [chosenServerId, setChosenServerId] = useState<string | null>(null);
  const selected =
    eligible.find((item) => item.id === chosenServerId) ??
    eligible.find((item) => item.id === workspace.activeServer.id) ??
    eligible[0] ??
    null;

  function proceed() {
    if (!server || !selected) return;
    router.dismissTo("/connected");
    router.push({
      pathname: "/server-settings/mcp-server",
      params: { serverId: selected.id, installName: server.name, installUrl: server.url },
    });
  }

  if (!server)
    return (
      <SettingsContent>
        <SettingsNote>{t("mobile.link.unavailable.description")}</SettingsNote>
      </SettingsContent>
    );
  return (
    <SettingsContent>
      <SheetSaveAction
        dirty
        canSave={selected !== null}
        pending={false}
        label={t("common.continue")}
        onSave={proceed}
      />
      <View className="gap-3 px-4">
        <Typography.Paragraph>
          {t("mobile.link.mcpInstall.description", { name: server.name, url: server.url })}
        </Typography.Paragraph>
        <Typography.Paragraph className="text-grouped-secondary">
          {t("mobile.link.mcpInstall.notSaved")}
        </Typography.Paragraph>
      </View>
      {eligible.length > 0 ? (
        <ServerChoices servers={eligible} selectedId={selected?.id ?? null} onSelect={setChosenServerId} />
      ) : (
        <SettingsNote>{t("mobile.link.mcpInstall.server.none")}</SettingsNote>
      )}
    </SettingsContent>
  );
}

function ServerChoices({
  servers,
  selectedId,
  onSelect,
}: {
  servers: MobileServer[];
  selectedId: string | null;
  onSelect: (serverId: string) => void;
}) {
  const { t } = useText();
  const foreground = useThemeColor("foreground");
  return (
    <SettingsSection
      title={t("mobile.link.mcpInstall.server.title")}
      footer={t("mobile.link.mcpInstall.server.footer")}
    >
      {servers.map((server) => (
        <Pressable
          key={server.id}
          accessibilityRole="radio"
          accessibilityLabel={server.name}
          accessibilityState={{ checked: server.id === selectedId }}
          onPress={() => {
            void haptics.selection();
            onSelect(server.id);
          }}
          className="min-h-12 flex-row items-center gap-3 px-4 py-3"
        >
          <Typography.Paragraph numberOfLines={1} className="min-w-0 flex-1">
            {server.name}
          </Typography.Paragraph>
          {server.id === selectedId ? <Check size={18} color={foreground} /> : null}
        </Pressable>
      ))}
    </SettingsSection>
  );
}
