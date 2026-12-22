import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { Spinner, Typography } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { AvatarThumbnail } from "@/features/agents/components/bloub-avatar";
import { mobileAnalytics } from "@/features/analytics/mobile-analytics";
import { useMobileSession, useQueryScope } from "@/features/auth/context/mobile-session-context";
import { SettingsNote, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { SaveError } from "@/shared/components/save-error";
import { SheetCloseAction } from "@/shared/components/sheet-close-action";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { RetryLine } from "@/shared/components/states/state-views";
import { haptics } from "@/shared/lib/haptics";
import { useSaveFailure } from "@/shared/lib/save-failure";
import { useText } from "@/shared/lib/text";
import { Check } from "@/shared/ui/icons";
import { loadMarketplaceSkill } from "../api/marketplace-catalog";
import { useMarketplaceInstalled } from "../model/use-marketplace";
import { useSkillLibrary } from "../model/use-skill-library";

export function MarketplaceSkillAgentsScreen() {
  const { t, errorMessage } = useText();
  const { serverId, skillId, source } = useLocalSearchParams<{
    serverId: string;
    skillId: string;
    source?: string;
  }>();
  const fromLibrary = source === "library";
  const { session } = useMobileSession();
  const apiUrl = session?.apiUrl ?? null;
  const library = useSkillLibrary(serverId);
  const catalogSkill = useQuery({
    queryKey: queryKeys.marketplace(apiUrl, "skill", skillId),
    enabled: apiUrl !== null && !fromLibrary,
    retry: false,
    queryFn: ({ signal }) => loadMarketplaceSkill(apiUrl ?? "", skillId, signal),
  });
  const catalog = {
    skill: catalogSkill.data,
    loading: catalogSkill.isPending,
    failed: catalogSkill.isError,
    retrying: catalogSkill.isFetching,
    refetch: catalogSkill.refetch,
  };
  const skill = fromLibrary ? { ...library, skill: library.skills.find((item) => item.id === skillId) } : catalog;
  const { installAgentSkill } = useMobileWorkspaceActions();
  const queryClient = useQueryClient();
  const queryScope = useQueryScope();
  const canManage = useMobileWorkspaceSelector((workspace) => workspace.canManageAgentSkills(serverId));
  const installed = useMarketplaceInstalled(serverId);
  const holders = new Set(installed.skillAgentIds(skillId));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const { failure, fail, clear } = useSaveFailure();
  const accent = String(useCSSVariable("--openbot-accent-text"));
  const lock = useRef(false);
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(pending, () => undefined);
  useEffect(() => {
    if (leaving) router.back();
  }, [leaving]);

  function toggle(agentId: string) {
    void haptics.selection();
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      return next;
    });
  }

  async function install() {
    const target = fromLibrary
      ? skill.skill && { skillId }
      : catalogSkill.data && { skillId: catalogSkill.data.id, versionId: catalogSkill.data.versionId };
    if (lock.current || chosen.size === 0 || !target) return;
    lock.current = true;
    setPending(true);
    clear();
    const added: string[] = [];
    try {
      await mobileAnalytics.operation("marketplace_action", { entity: "skill", action: "install" }, async () => {
        for (const agentId of chosen) {
          await installAgentSkill({ agentId, ...target }, serverId);
          added.push(agentId);
        }
      });
      void haptics.notification("success");
      setPending(false);
      setLeaving(true);
    } catch (cause) {
      fail(cause, errorMessage(cause, t("mobile.marketplace.installFailed")));
      setChosen((current) => new Set([...current].filter((agentId) => !added.includes(agentId))));
      lock.current = false;
      setPending(false);
    } finally {
      for (const agentId of added)
        void queryClient.invalidateQueries({ queryKey: queryKeys.agentInfo(queryScope, serverId, agentId) });
      if (fromLibrary) void queryClient.invalidateQueries({ queryKey: queryKeys.skillLibrary(queryScope, serverId) });
    }
  }

  return (
    <SheetScrollView
      className="bg-sheet"
      contentContainerClassName="gap-5 px-4 pb-safe-offset-5 pt-5"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen
        options={{ title: t("mobile.marketplace.skill.chooseAgents"), headerBackButtonDisplayMode: "minimal" }}
      />
      {fromLibrary ? <SheetCloseAction disabled={pending} onPress={() => router.back()} /> : null}
      <SheetSaveAction
        dirty={chosen.size > 0}
        canSave={canManage && skill.skill !== undefined}
        pending={pending}
        label={t("mobile.marketplace.skill.add")}
        pendingLabel={t("mobile.marketplace.skill.adding")}
        onSave={() => void install()}
      />
      {skill.loading ? <Spinner className="mt-10 self-center" /> : null}
      {skill.failed ? (
        <View className="px-4">
          <RetryLine
            message={t("mobile.marketplace.skill.loadFailed")}
            retrying={skill.retrying}
            onRetry={() => void skill.refetch()}
          />
        </View>
      ) : null}
      {fromLibrary && library.loaded && !skill.skill ? (
        <SettingsNote>{t("mobile.marketplace.skill.loadFailed")}</SettingsNote>
      ) : null}
      <SaveError failure={failure} className="px-4" />
      {installed.agents.length === 0 ? (
        <SettingsNote>{t("mobile.marketplace.skill.noServerAgents")}</SettingsNote>
      ) : (
        <SettingsSection
          title={skill.skill ? t("mobile.marketplace.skill.addNamed", { name: skill.skill.name }) : undefined}
          footer={t("mobile.marketplace.skill.addToHint")}
        >
          {installed.agents.map((agent) => {
            const has = holders.has(agent.id);
            const selected = chosen.has(agent.id);
            return (
              <SettingsRow
                key={agent.id}
                leading={<AvatarThumbnail seed={agent.avatarSeed} hue={agent.avatarHue} size={30} />}
                disabled={has || pending}
                disclosure={false}
                accessibilityLabel={has ? t("mobile.marketplace.skill.agentHasIt", { name: agent.name }) : agent.name}
                trailing={
                  has ? (
                    <Typography.Paragraph type="body-sm" className="text-grouped-secondary">
                      {t("mobile.marketplace.skill.hasIt")}
                    </Typography.Paragraph>
                  ) : selected ? (
                    <Check color={accent} size={20} />
                  ) : undefined
                }
                onPress={has ? undefined : () => toggle(agent.id)}
              >
                <Typography.Paragraph numberOfLines={1}>{agent.name}</Typography.Paragraph>
              </SettingsRow>
            );
          })}
        </SettingsSection>
      )}
    </SheetScrollView>
  );
}
