import { router, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useEffect, useMemo } from "react";
import { View } from "react-native";
import { BloubAvatarThumbnail } from "@/features/agents/components/bloub-avatar";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { sameAgentsApartFromMessage } from "@/features/workspace/model/directory-agents";
import { useText } from "@/shared/lib/text";
import { useChannelWaits } from "../components/use-channel-waits";

const AVATAR_SIZE = 28;

export function ChannelWaitsScreen() {
  const { channelId, serverId } = useLocalSearchParams<{ channelId: string; serverId: string }>();
  const { t, format } = useText();
  const { rows, workingAgentIds } = useChannelWaits(serverId, channelId);
  const agents = useMobileWorkspaceSelector((current) => current.agents, sameAgentsApartFromMessage);
  const serverAgents = useMemo(() => agents.filter((agent) => agent.serverId === serverId), [agents, serverId]);
  const workingNames = workingAgentIds.flatMap((id) => serverAgents.find((agent) => agent.id === id)?.name ?? []);
  const empty = rows.length === 0;
  useEffect(() => {
    if (empty && router.canGoBack()) router.back();
  }, [empty]);
  return (
    <SettingsContent>
      <SettingsSection
        footer={workingNames.length ? t("mobile.channel.chat.workingNow", { names: format.list(workingNames) }) : null}
      >
        {rows.map((row) => {
          const agent = serverAgents.find((candidate) => candidate.id === row.agentId);
          return (
            <SettingsRow
              key={row.sentence}
              leading={
                agent ? (
                  <BloubAvatarThumbnail
                    agentId={agent.id}
                    serverId={agent.serverId}
                    hue={agent.avatarHue}
                    color={agent.avatarColor}
                    seed={agent.avatarSeed}
                    size={AVATAR_SIZE}
                  />
                ) : (
                  <View className="rounded-full bg-control" style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }} />
                )
              }
            >
              <Typography>{row.name}</Typography>
              <Typography.Paragraph type="body-sm" className="text-grouped-secondary">
                {row.reason}
              </Typography.Paragraph>
            </SettingsRow>
          );
        })}
      </SettingsSection>
    </SettingsContent>
  );
}
