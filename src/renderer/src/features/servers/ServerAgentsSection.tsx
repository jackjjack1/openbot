import {
  type AgentDefaultChoice,
  type AgentDefaultSetting,
  type AgentDefaultsAgentValues,
  type AgentDefaultsOverview,
  type AgentStatus,
  type AgentVoiceChange,
  type AgentVoiceChanges,
  agentDefaultChoiceValues,
  type CustomProviderSummary,
  type OpenBotDesktopApi,
  type UpdateAgentDefaultsInput,
  withAgentVoiceChange,
} from "@openbot/contracts/ipc";
import { PROVIDER_ACCOUNTS_CAPABILITY } from "@openbot/contracts/team-protocol/provider-accounts-v1";
import { Alert, AlertContent, AlertDescription, ItemGroup, SettingsSection } from "@openbot/ui";
import type { RoleAgent } from "@openbot/ui/features/servers/ServerRoles";
import { AgentModelsHubSection, AgentModelsPage } from "@openbot/ui/features/settings/AgentModelsPage";
import { AgentVoicesList, type AgentVoiceValue } from "@openbot/ui/features/settings/AgentVoiceSelect";
import {
  type AgentModelChange,
  type AgentModelsAgent,
  type AgentModelsCatalog,
  type AgentModelTarget,
  agentRuntimeKey,
  restoreAgentModel,
  usesTarget,
  withAgentModelChange,
} from "@openbot/ui/features/settings/agent-models";
import {
  type AgentDefaultsAgent,
  agentDefaultSettingTitle,
  SettingsAgentsTab,
} from "@openbot/ui/features/settings/SettingsAgentsTab";
import { currentText, useText } from "@openbot/ui/text";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, createStore, onSettled, Show, untrack } from "solid-js";
import { actionToast } from "../../action-toast";
import { MeetModelSetting } from "../settings/MeetModelSetting";
import {
  agentModelTargetName,
  sendAgentModelChanges,
  showAgentModelFailure,
  showAgentModelFailures,
  showAgentModelsChanged,
} from "./agent-model-writes";
import { ServerAgentLimitSetting } from "./ServerAgentLimitSetting";
import { ServerGeminiLiveKeySetting } from "./ServerGeminiLiveKeySetting";
import { ServerMediaApprovalSetting } from "./ServerMediaApprovalSetting";
import { ServerTimezoneSetting } from "./ServerTimezoneSetting";
import { ServerTurnLimitsSetting } from "./ServerTurnLimitsSetting";
import { ServerVoiceModelSetting } from "./ServerVoiceModelSetting";
import { serverCanAdminister, serverHasAgentDefaults } from "./server-capabilities";
import type { ServerSettingsSectionHost } from "./server-settings-section";

export type HostAgentDefaultsCalls = Pick<
  OpenBotDesktopApi["agent"],
  "getAgentDefaultsOverview" | "updateAgentDefaultsOverview" | "setAgentDefaultChoice"
>;

export type AgentModelCalls = Pick<OpenBotDesktopApi["agent"], "getStatus" | "listModels"> & {
  listAgents: (serverId: string) => Promise<readonly AgentModelsAgent[]>;
  updateAgent: (input: AgentModelChange, serverId: string) => Promise<unknown>;
};

interface ServerAgentModelsOptions {
  calls: AgentModelCalls;
  agentStatus?: AgentStatus | undefined;
  customProviders?: readonly CustomProviderSummary[] | undefined;
  onModelsChanged?: (listener: (serverId: string) => void) => () => void;
}

type SettingsAgent = RoleAgent & AgentVoiceValue & AgentModelsAgent;

export interface ServerAgentDefaultsOptions {
  calls?: HostAgentDefaultsCalls;
  listAgents: () => Promise<readonly SettingsAgent[]>;
  models?: ServerAgentModelsOptions;
  setAgentVoices?: (input: AgentVoiceChanges) => Promise<unknown>;
  onAgentsChanged?: (listener: (serverId: string) => void) => () => void;
}

interface AgentsState {
  overview: AgentDefaultsOverview | null;
  profiles: SettingsAgent[];
  loadFailed: boolean;
  setting: AgentDefaultSetting | null;
  modelsOpen: boolean;
  modelsFailed: boolean;
}

export interface ServerAgentsSection {
  available: () => boolean;
  Panel: () => JSX.Element;
  crumb: () => { title: string; back: () => void } | null;
  resetForServer(): void;
}

function ownValues(values: AgentDefaultsAgentValues): Omit<AgentDefaultsAgent, keyof RoleAgent> {
  return {
    ...(values.allowAutomation === null ? {} : { allowAutomation: values.allowAutomation }),
    ...(values.allowNewChat === null ? {} : { allowNewChat: values.allowNewChat }),
    ...(values.quickAcknowledgement === null ? {} : { quickAcknowledgement: values.quickAcknowledgement }),
    ...(values.busyMessageMode === null ? {} : { busyMessageMode: values.busyMessageMode }),
  };
}

function showVoicesSaveFailure(error: unknown): void {
  const { t, errorMessage } = currentText();
  actionToast.error(errorMessage(error, t("agentSettings.voice.list.saveFailed")), {
    id: "server-settings-agent-voices-save-failed",
    report: { operation: "settings", source: "action", cause_code: "unknown" },
  });
}

function showSaveFailure(error: unknown): void {
  const { t, errorMessage } = currentText();
  actionToast.error(errorMessage(error, t("agent.error.settingsFailed")), {
    id: "server-settings-agent-defaults-save-failed",
    report: { operation: "settings", source: "action", cause_code: "unknown" },
  });
}

export function createServerAgentsSection(
  host: ServerSettingsSectionHost,
  visible: () => boolean,
): ServerAgentsSection {
  const { t } = useText();
  const { props, local, actionsAvailable, busy, run } = host;
  const calls = (): HostAgentDefaultsCalls => props.agentDefaults?.calls ?? window.openbot.agent;
  const [state, setState] = createStore<AgentsState>({
    overview: null,
    profiles: [],
    loadFailed: false,
    setting: null,
    modelsOpen: false,
    modelsFailed: false,
  });
  const [hostCatalog, setHostCatalog] = createSignal<AgentModelsCatalog | null>(null);
  let generation = 0;
  let catalogGeneration = 0;
  let modelWrites: Promise<void> = Promise.resolve();
  let writeGeneration = 0;
  let writes = 0;
  let reloadAfterWrites = false;

  const defaultsAvailable = () => Boolean(props.agentDefaults) && serverHasAgentDefaults(props.server);
  const timezone = () =>
    serverCanAdminister(props.server, "host-timezone-v1") && actionsAvailable() ? props.hostTimezone : undefined;
  const turnLimits = () =>
    serverCanAdminister(props.server, "host-turn-limits-v1") && actionsAvailable() ? props.hostTurnLimits : undefined;
  const agentLimit = () =>
    serverCanAdminister(props.server, "host-agent-limit-v1") && actionsAvailable() ? props.hostAgentLimit : undefined;
  const voiceModel = () =>
    !local() && serverCanAdminister(props.server, "host-voice-model-v1") && actionsAvailable()
      ? props.hostVoiceModel
      : undefined;
  const meetModel = () =>
    !local() && serverCanAdminister(props.server, "agent-meet-model-v1") && actionsAvailable()
      ? props.hostVoiceModel
      : undefined;
  const geminiLiveKey = () =>
    !local() && serverCanAdminister(props.server, "gemini-live-voice-v1") && actionsAvailable()
      ? props.geminiLiveKey
      : undefined;
  const mediaApprovalCredits = () =>
    serverCanAdminister(props.server, "media-approval-credits-v1") && actionsAvailable()
      ? props.mediaApprovalCredits
      : undefined;
  const voicesAvailable = () => defaultsAvailable() && serverCanAdminister(props.server, "agent-voices-v1");
  const available = () =>
    defaultsAvailable() ||
    Boolean(timezone() || turnLimits() || voiceModel() || meetModel() || geminiLiveKey() || mediaApprovalCredits());

  function load(serverId: string): void {
    const options = props.agentDefaults;
    if (!options) return;
    const current = ++generation;
    Promise.all([calls().getAgentDefaultsOverview(serverId), options.listAgents()]).then(
      ([overview, profiles]) => {
        if (current !== generation) return;
        if (writes > 0) {
          reloadAfterWrites = true;
          return;
        }
        setState((draft) => {
          draft.overview = overview;
          draft.profiles = [...profiles];
          draft.loadFailed = false;
        });
      },
      () => {
        if (current !== generation) return;
        setState((draft) => {
          draft.loadFailed = true;
        });
      },
    );
  }

  function loadCatalog(serverId: string): void {
    const calls = props.agentDefaults?.models?.calls;
    if (!calls) return;
    const current = ++catalogGeneration;
    Promise.all([calls.listModels(serverId), calls.getStatus(serverId)]).then(
      ([models, status]) => {
        if (current !== catalogGeneration) return;
        setHostCatalog({ models, status });
        setState((draft) => {
          draft.modelsFailed = false;
        });
      },
      () => {
        if (current !== catalogGeneration) return;
        setState((draft) => {
          draft.modelsFailed = true;
        });
      },
    );
  }

  const catalog = createMemo((): AgentModelsCatalog | null => {
    const read = hostCatalog();
    const options = props.agentDefaults?.models;
    if (!read || !options) return null;
    return {
      models: read.models,
      status: options.agentStatus ?? read.status,
      customProviders: options.customProviders,
    };
  });

  function finishWrite(): void {
    writes--;
    if (writes > 0 || !reloadAfterWrites) return;
    reloadAfterWrites = false;
    if (shown()) load(props.server.id);
  }

  const onList = () => !state.setting && !state.modelsOpen;

  function showList(): void {
    setState((draft) => {
      draft.setting = null;
      draft.modelsOpen = false;
    });
  }

  const shown = () => props.open && visible() && defaultsAvailable();

  onSettled(() => {
    const listener = (serverId: string) => {
      if (serverId !== props.server.id || !shown()) return;
      if (writes > 0) reloadAfterWrites = true;
      else load(serverId);
    };
    const options = props.agentDefaults;
    if (!options) return;
    if (options.onAgentsChanged) return options.onAgentsChanged(listener);
    return window.openbot.agent.onScopedEvent(({ serverId, event }) => {
      if (event.type === "agents-changed" || event.type === "agent-voices-changed") listener(serverId);
    });
  });

  onSettled(() => {
    const listener = (serverId: string) => {
      if (serverId === props.server.id && shown()) loadCatalog(serverId);
    };
    const options = props.agentDefaults?.models;
    if (!options) return;
    if (options.onModelsChanged) return options.onModelsChanged(listener);
    return window.openbot.agent.onScopedEvent(({ serverId, event }) => {
      if (event.type === "status" && (event.status.phase === "ready" || event.status.phase === "blocked"))
        listener(serverId);
    });
  });

  createEffect(
    () => (shown() ? props.server.id : null),
    (serverId) => {
      if (!serverId) {
        showList();
        return;
      }
      untrack(() => {
        load(serverId);
        loadCatalog(serverId);
      });
    },
  );

  const agents = (): AgentDefaultsAgent[] => {
    const overview = state.overview;
    if (!overview) return [];
    const values = new Map(overview.agents.map((item) => [item.agentId, item]));
    return state.profiles.flatMap((profile) => {
      const own = values.get(profile.id);
      return own ? [{ ...profile, ...ownValues(own) }] : [];
    });
  };

  function save(
    serverId: string,
    change: (draft: AgentDefaultsOverview) => void,
    send: () => Promise<AgentDefaultsOverview>,
  ): void {
    const current = ++writeGeneration;
    writes++;
    setState((draft) => {
      if (draft.overview) change(draft.overview);
    });
    send()
      .then(
        (overview) => {
          if (current !== writeGeneration || serverId !== props.server.id) return;
          setState((draft) => {
            draft.overview = overview;
          });
        },
        (error: unknown) => {
          showSaveFailure(error);
          reloadAfterWrites = true;
        },
      )
      .finally(finishWrite);
  }

  function updateDefaults(input: UpdateAgentDefaultsInput): void {
    const serverId = props.server.id;
    save(
      serverId,
      (overview) => {
        const { busyMessageMode, ...defaults } = input;
        if (busyMessageMode) overview.busyMessageMode = busyMessageMode;
        Object.assign(overview.defaults, defaults);
      },
      () => calls().updateAgentDefaultsOverview(input, serverId),
    );
  }

  function changeChoice(agentIds: readonly string[], setting: AgentDefaultSetting, choice: AgentDefaultChoice): void {
    const serverId = props.server.id;
    const values = agentDefaultChoiceValues(setting, choice);
    save(
      serverId,
      (overview) => {
        for (const item of overview.agents) if (agentIds.includes(item.agentId)) Object.assign(item, values);
      },
      () => calls().setAgentDefaultChoice({ agentIds: [...agentIds], setting, choice }, serverId),
    );
  }

  function changeVoices(entries: readonly AgentVoiceChange[]): void {
    const serverId = props.server.id;
    const input: AgentVoiceChanges = { agents: [...entries] };
    const send =
      props.agentDefaults?.setAgentVoices ?? ((voices) => window.openbot.agent.setAgentVoices(voices, serverId));
    writes++;
    setState((draft) => {
      for (const entry of entries) {
        const index = draft.profiles.findIndex((item) => item.id === entry.agentId);
        const profile = draft.profiles[index];
        if (profile) draft.profiles[index] = withAgentVoiceChange(profile, entry);
      }
    });
    send(input)
      .catch((error: unknown) => {
        showVoicesSaveFailure(error);
        reloadAfterWrites = true;
      })
      .finally(finishWrite);
  }

  function showModelChanges(serverId: string, changes: readonly AgentModelChange[]): void {
    if (serverId !== props.server.id) return;
    setState((draft) => {
      for (const change of changes) {
        const index = draft.profiles.findIndex((item) => item.id === change.agentId);
        const profile = draft.profiles[index];
        if (profile) draft.profiles[index] = withAgentModelChange(profile, change);
      }
    });
  }

  function queueModelWrites(work: (calls: AgentModelCalls) => Promise<void>): void {
    const modelCalls = props.agentDefaults?.models?.calls;
    if (!modelCalls) return;
    writes++;
    const done = modelWrites.then(() => work(modelCalls));
    modelWrites = done.catch(() => undefined);
    void done.finally(() => {
      reloadAfterWrites = true;
      finishWrite();
    });
  }

  function undoAgentModels(
    serverId: string,
    before: readonly AgentModelChange[],
    written: ReadonlyMap<string, string>,
  ): void {
    queueModelWrites(async ({ listAgents, updateAgent }) => {
      try {
        const current = new Map((await listAgents(serverId)).map((agent) => [agent.id, agentRuntimeKey(agent)]));
        const changes = before.filter(({ agentId }) => current.get(agentId) === written.get(agentId));
        showModelChanges(serverId, changes);
        const { errors } = await sendAgentModelChanges(changes, (change) => updateAgent(change, serverId));
        showAgentModelFailures(errors);
      } catch (error) {
        showAgentModelFailures([error]);
      }
    });
  }

  function changeAgentModel(change: AgentModelChange): void {
    const serverId = props.server.id;
    showModelChanges(serverId, [change]);
    queueModelWrites(async ({ updateAgent }) => {
      const { errors } = await sendAgentModelChanges([change], (item) => updateAgent(item, serverId));
      if (errors.length > 0) showAgentModelFailure(change, errors[0]);
    });
  }

  function changeAgentModels(agents: readonly AgentModelsAgent[], target: AgentModelTarget): void {
    const read = catalog();
    if (!read || agents.length === 0) return;
    const serverId = props.server.id;
    const model = agentModelTargetName(target, read);
    const before = agents.flatMap((agent) => restoreAgentModel(agent) ?? []);
    const changes = agents.map((agent) => ({ agentId: agent.id, ...target }));
    showModelChanges(serverId, changes);
    queueModelWrites(async ({ listAgents, updateAgent }) => {
      const { changed, errors } = await sendAgentModelChanges(changes, (change) => updateAgent(change, serverId));
      showAgentModelFailures(errors);
      if (changed.length === 0) return;
      const saved = await listAgents(serverId).catch(() => null);
      const written = new Map(
        saved
          ?.filter((agent) => changed.includes(agent.id) && usesTarget(agent, target))
          .map((agent) => [agent.id, agentRuntimeKey(agent)]),
      );
      const undo = before.filter((change) => written.has(change.agentId));
      showAgentModelsChanged(
        changed.length,
        model,
        undo.length > 0 ? () => undoAgentModels(serverId, undo, written) : undefined,
      );
    });
  }

  const scope = () => (local() ? "computer" : "server");

  function Panel() {
    return (
      <>
        <Show when={defaultsAvailable() && !state.setting}>
          <AgentModels />
        </Show>
        <Show when={onList() && (timezone() || turnLimits() || agentLimit())}>
          <SettingsSection title={t("server.settings.threadsCard")}>
            <ItemGroup class="settings-modal-card">
              <Show when={timezone()}>
                {(options) => (
                  <ServerTimezoneSetting
                    {...options()}
                    serverId={props.server.id}
                    disabled={Boolean(busy())}
                    menuMount={host.menuMount()}
                    run={run}
                  />
                )}
              </Show>
              <Show when={turnLimits()}>
                {(options) => (
                  <ServerTurnLimitsSetting
                    {...options()}
                    serverId={props.server.id}
                    disabled={Boolean(busy())}
                    menuMount={host.menuMount()}
                    run={run}
                  />
                )}
              </Show>
              <Show when={agentLimit()}>
                {(options) => (
                  <ServerAgentLimitSetting
                    {...options()}
                    serverId={props.server.id}
                    disabled={Boolean(busy())}
                    menuMount={host.menuMount()}
                    run={run}
                  />
                )}
              </Show>
            </ItemGroup>
          </SettingsSection>
        </Show>
        <Show when={onList() && mediaApprovalCredits()}>
          {(options) => (
            <SettingsSection title={t("server.settings.creditsCard")}>
              <ItemGroup class="settings-modal-card">
                <ServerMediaApprovalSetting
                  {...options()}
                  serverId={props.server.id}
                  disabled={Boolean(busy())}
                  run={run}
                />
              </ItemGroup>
            </SettingsSection>
          )}
        </Show>
        <Show when={onList() && voiceModel()}>
          {(options) => (
            <ServerVoiceModelSetting
              {...options()}
              serverId={props.server.id}
              disabled={Boolean(busy())}
              menuMount={host.menuMount()}
              run={run}
            />
          )}
        </Show>
        <Show when={onList() && meetModel()}>
          {(options) => (
            <MeetModelSetting
              serverId={props.server.id}
              callId={null}
              request={options().meetModelSettings}
              mount={host.menuMount()}
              disabled={Boolean(busy())}
            />
          )}
        </Show>
        <Show when={onList() && geminiLiveKey()}>
          {(options) => <ServerGeminiLiveKeySetting {...options()} serverId={props.server.id} run={run} />}
        </Show>
        <Show when={defaultsAvailable() && !state.modelsOpen}>
          <AgentDefaults />
        </Show>
        <Show when={onList() && voicesAvailable() && state.overview}>
          <AgentVoicesList
            agents={state.profiles}
            onChange={changeVoices}
            disabled={Boolean(busy())}
            menuMount={host.menuMount()}
          />
        </Show>
      </>
    );
  }

  function AgentModels() {
    return (
      <Show
        when={state.profiles.length > 0 && catalog()}
        fallback={
          <Show when={state.modelsFailed}>
            <Alert tone="danger" role="alert">
              <AlertContent>
                <AlertDescription>{t("settings.agentModels.loadFailed")}</AlertDescription>
              </AlertContent>
            </Alert>
          </Show>
        }
      >
        {(read) => (
          <Show
            when={state.modelsOpen}
            fallback={
              <AgentModelsHubSection
                agents={state.profiles}
                catalog={read()}
                onOpen={() =>
                  setState((draft) => {
                    draft.modelsOpen = true;
                  })
                }
              />
            }
          >
            <AgentModelsPage
              agents={state.profiles}
              catalog={read()}
              accountChoice={serverCanAdminister(props.server, PROVIDER_ACCOUNTS_CAPABILITY)}
              disabled={Boolean(busy())}
              menuMount={host.menuMount()}
              onAgentChange={changeAgentModel}
              onBulkChange={changeAgentModels}
            />
          </Show>
        )}
      </Show>
    );
  }

  function AgentDefaults() {
    return (
      <Show
        when={state.overview}
        fallback={
          <Show when={state.loadFailed}>
            <Alert tone="danger" role="alert">
              <AlertContent>
                <AlertDescription>{t("settings.agentDefaults.loadFailed")}</AlertDescription>
              </AlertContent>
            </Alert>
          </Show>
        }
      >
        {(overview) => (
          <SettingsAgentsTab
            scope={scope()}
            agents={agents()}
            loadFailed={state.loadFailed}
            defaults={overview().defaults}
            steer={overview().busyMessageMode === "steer"}
            setting={state.setting}
            menuMount={host.menuMount()}
            onOpen={(setting) =>
              setState((draft) => {
                draft.setting = setting;
              })
            }
            onDefaultChange={(setting, on) =>
              updateDefaults(
                setting === "busyMessageMode" ? { busyMessageMode: on ? "steer" : "queue" } : { [setting]: on },
              )
            }
            onPlanStartChange={(planStartAfterMs) => updateDefaults({ planStartAfterMs })}
            onAutomationLimitChange={(automationRunsPerHour) => updateDefaults({ automationRunsPerHour })}
            onCommitCoAuthorChange={(commitCoAuthor) => updateDefaults({ commitCoAuthor })}
            onChoiceChange={changeChoice}
          />
        )}
      </Show>
    );
  }

  return {
    available,
    Panel,
    crumb() {
      if (state.modelsOpen) return { title: t("settings.agentModels.title"), back: showList };
      const setting = state.setting;
      if (!setting) return null;
      return { title: t(agentDefaultSettingTitle(setting)), back: showList };
    },
    resetForServer() {
      generation++;
      writeGeneration++;
      catalogGeneration++;
      setHostCatalog(null);
      setState((draft) => {
        draft.overview = null;
        draft.profiles = [];
        draft.loadFailed = false;
        draft.setting = null;
        draft.modelsOpen = false;
        draft.modelsFailed = false;
      });
    },
  };
}
