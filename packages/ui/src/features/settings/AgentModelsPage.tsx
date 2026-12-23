import { foreignProvider, isKnownAgentProvider } from "@openbot/contracts/agent-providers";
import { type AgentReasoningEffort, agentNextProviderAccountId, workspaceAccessEnforced } from "@openbot/contracts/ipc";
import {
  Button,
  buttonVariants,
  ChevronDown,
  ChevronRight,
  ConfirmDialog,
  Cpu,
  DropdownMenu,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Search,
  SettingsSection,
  Text,
} from "@openbot/ui";
import { createMemo, createSignal, createStore, For, Show } from "solid-js";
import { ProviderModelPicker } from "../../components/ProviderModelPicker";
import { useText } from "../../text";
import { AgentAvatar } from "../agents/AgentAvatar";
import {
  type AgentModelChange,
  type AgentModelGroup,
  type AgentModelsAgent,
  type AgentModelsCatalog,
  type AgentModelTarget,
  agentModelGroups,
  agentModelKey,
  modelOptionOf,
  newestModelTarget,
  nextAgentRuntime,
  splitByTarget,
  supportedEffort,
} from "./agent-models";

const FACES = 4;
const NAMES = 2;
const SEARCH_FROM = 8;

type ChangeScope = { kind: "shown" } | { kind: "model"; group: AgentModelGroup };

function AgentFace(props: { agent: AgentModelsAgent; size: "sm" | "md" }) {
  return (
    <span class="integrations-agent-face" data-size={props.size}>
      <AgentAvatar agent={props.agent} motion="idle" />
    </span>
  );
}

function AgentFaces(props: { agents: readonly AgentModelsAgent[] }) {
  const { format } = useText();
  return (
    <span class="integrations-face-stack" aria-hidden="true">
      <For each={props.agents.slice(0, FACES)}>{(agent) => <AgentFace agent={agent} size="sm" />}</For>
      <Show when={props.agents.length > FACES}>
        <span class="integrations-face-more">{`+${format.number(props.agents.length - FACES)}`}</span>
      </Show>
    </span>
  );
}

export function AgentModelsHubSection(props: {
  agents: readonly AgentModelsAgent[];
  catalog: AgentModelsCatalog;
  onOpen: () => void;
}) {
  const { t } = useText();
  const models = createMemo(() => agentModelGroups(props.agents, props.catalog).length);
  return (
    <SettingsSection title={t("settings.agentModels.section")}>
      <ItemGroup class="settings-modal-card">
        <Item class="settings-modal-row integrations-hub-row">
          <Button
            type="button"
            variant="ghost"
            class="integrations-hub-hitarea"
            aria-label={t("settings.agentDefaults.open", { name: t("settings.agentModels.title") })}
            onClick={() => props.onOpen()}
          />
          <ItemContent>
            <ItemTitle>{t("settings.agentModels.title")}</ItemTitle>
            <ItemDescription>{t("settings.agentModels.inUse", { count: models() })}</ItemDescription>
          </ItemContent>
          <ItemActions class="integrations-hub-actions">
            <AgentFaces agents={props.agents} />
            <Text variant="label-sm" tone="muted" class="server-roles-member-count">
              {t("server.roles.agentCount", { count: props.agents.length })}
            </Text>
            <ChevronRight class="integrations-hub-chevron" aria-hidden="true" />
          </ItemActions>
        </Item>
      </ItemGroup>
    </SettingsSection>
  );
}

interface AgentModelsPageProps {
  agents: readonly AgentModelsAgent[];
  catalog: AgentModelsCatalog;
  accountChoice: boolean;
  disabled?: boolean | undefined;
  menuMount?: HTMLElement | undefined;
  onAgentChange: (change: AgentModelChange) => void;
  onBulkChange: (agents: readonly AgentModelsAgent[], target: AgentModelTarget) => void;
}

function AgentModelPill(props: { agent: AgentModelsAgent; page: AgentModelsPageProps }) {
  const { t } = useText();
  const runtime = () => nextAgentRuntime(props.agent);
  const provider = () => {
    const current = runtime().provider;
    return isKnownAgentProvider(current) ? current : "claude";
  };
  return (
    <ProviderModelPicker
      ariaLabel={t("settings.agentModels.agentLabel", { name: props.agent.name })}
      provider={provider()}
      foreignProvider={foreignProvider(runtime().provider)}
      value={runtime().model}
      modelOptions={props.page.catalog.models}
      agentStatus={props.page.catalog.status}
      customProviders={props.page.catalog.customProviders}
      disabled={props.page.disabled}
      reasoningEffort={runtime().reasoningEffort}
      accountChoice={props.page.accountChoice}
      providerAccountId={agentNextProviderAccountId(props.agent)}
      workspaceOnly={workspaceAccessEnforced(props.agent)}
      confirmsSelection
      portalClass="agent-models-picker"
      onReasoningEffortChange={(reasoningEffort) =>
        props.page.onAgentChange({ agentId: props.agent.id, reasoningEffort })
      }
      onChange={(model, nextProvider, accountId, effort) =>
        props.page.onAgentChange({
          agentId: props.agent.id,
          provider: nextProvider,
          model,
          reasoningEffort: supportedEffort(
            modelOptionOf(props.page.catalog, nextProvider, model),
            effort ?? runtime().reasoningEffort,
          ),
          ...(accountId === undefined ? {} : { providerAccountId: accountId }),
        })
      }
    />
  );
}

function ChangeAllMenu(props: {
  allLabel: string;
  groups: readonly AgentModelGroup[];
  disabled: boolean;
  mount: HTMLElement | undefined;
  onPick: (scope: ChangeScope) => void;
}) {
  const { t, format } = useText();
  return (
    <DropdownMenu.Root placement="bottom-end" gutter={4} modal={false}>
      <DropdownMenu.Trigger
        class={`${buttonVariants({ variant: "ghost", size: "sm" })} server-roles-member-trigger`}
        aria-label={t("settings.agentModels.changeAllLabel")}
        disabled={props.disabled}
      >
        <span class="server-roles-member-summary">{t("settings.agentModels.changeAll")}</span>
        <ChevronDown aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal mount={props.mount ?? document.body}>
        <DropdownMenu.Content class="agent-models-menu" aria-label={t("settings.agentModels.changeAllLabel")}>
          <DropdownMenu.Item onSelectAfterClose={() => props.onPick({ kind: "shown" })}>
            <span>{props.allLabel}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
          <For each={props.groups}>
            {(group) => (
              <DropdownMenu.Item onSelectAfterClose={() => props.onPick({ kind: "model", group })}>
                <span>{t("settings.agentModels.onModel", { model: group.name })}</span>
                <span class="ui-menu-trailing">{format.number(group.agents.length)}</span>
              </DropdownMenu.Item>
            )}
          </For>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

interface PendingChange {
  model: { key: string; name: string } | null;
  agentIds: readonly string[];
  target: AgentModelTarget;
}

function ChangeDialog(props: {
  open: boolean;
  title: string;
  agents: readonly AgentModelsAgent[];
  target: AgentModelTarget;
  catalog: AgentModelsCatalog;
  onTargetChange: (target: AgentModelTarget) => void;
  onCancel: () => void;
  onConfirm: (agents: readonly AgentModelsAgent[]) => void;
}) {
  const { t, format } = useText();
  const split = createMemo(() => splitByTarget(props.agents, props.target, props.catalog));
  const names = () => {
    const all = props.agents.map((agent) => agent.name);
    if (all.length <= NAMES + 1) return format.list(all);
    return t("server.mcp.agentsMore", { names: format.list(all.slice(0, NAMES)), count: all.length - NAMES });
  };
  const confirmLabel = () => {
    const count = split().changing.length;
    return count === 0 ? t("common.close") : t("settings.agentModels.change", { count });
  };
  const changeEffort = (reasoningEffort: AgentReasoningEffort) =>
    props.onTargetChange({ ...props.target, reasoningEffort });
  return (
    <ConfirmDialog
      tone="default"
      icon={<Cpu />}
      open={props.open}
      title={props.title}
      confirmLabel={confirmLabel()}
      onCancel={() => props.onCancel()}
      onConfirm={() => props.onConfirm(split().changing)}
    >
      <ItemGroup class="settings-modal-card">
        <ProviderModelPicker
          variant="field"
          portalClass="agent-models-picker"
          label={t("settings.agentModels.newModel")}
          ariaLabel={t("settings.agentModels.newModel")}
          provider={props.target.provider}
          value={props.target.model}
          modelOptions={props.catalog.models}
          agentStatus={props.catalog.status}
          customProviders={props.catalog.customProviders}
          reasoningEffort={props.target.reasoningEffort}
          onReasoningEffortChange={changeEffort}
          onChange={(model, provider, _account, effort) =>
            props.onTargetChange({
              provider,
              model,
              reasoningEffort: supportedEffort(
                modelOptionOf(props.catalog, provider, model),
                effort ?? props.target.reasoningEffort,
              ),
            })
          }
        />
      </ItemGroup>
      <div class="agent-models-dialog-agents">
        <AgentFaces agents={props.agents} />
        <Text variant="label-sm" tone="muted">
          {names()}
        </Text>
      </div>
      <Show when={split().unchanged > 0}>
        <Text variant="label-sm" tone="muted" class="agent-models-dialog-note">
          {t("settings.agentModels.alreadyUse", { count: split().unchanged })}
        </Text>
      </Show>
      <Show when={split().blocked > 0}>
        <Text variant="label-sm" tone="muted" class="agent-models-dialog-note">
          {t("settings.agentModels.cannotUse", { count: split().blocked })}
        </Text>
      </Show>
    </ConfirmDialog>
  );
}

export function AgentModelsPage(props: AgentModelsPageProps) {
  const { t } = useText();
  const [query, setQuery] = createSignal("");
  const [dialog, setDialog] = createStore<{ open: boolean; change: PendingChange | null }>({
    open: false,
    change: null,
  });
  const search = () => query().trim().toLocaleLowerCase();
  const shown = createMemo(() => {
    const text = search();
    if (!text) return props.agents;
    return props.agents.filter((agent) => `${agent.name} ${agent.title}`.toLocaleLowerCase().includes(text));
  });
  const changeable = (agents: readonly AgentModelsAgent[]) =>
    agents.filter((agent) => isKnownAgentProvider(nextAgentRuntime(agent).provider));
  const groups = createMemo(() => agentModelGroups(changeable(props.agents), props.catalog));
  const allLabel = () => {
    const count = changeable(shown()).length;
    return search() ? t("settings.agentModels.shown", { count }) : t("server.mcp.allAgents", { count });
  };
  const nothingToChange = () => Boolean(props.disabled) || changeable(shown()).length === 0;
  const pick = (scope: ChangeScope) => {
    const agents = scope.kind === "model" ? scope.group.agents : changeable(shown());
    const [largest] = agentModelGroups(agents, props.catalog);
    const target = newestModelTarget(largest?.agents ?? [], props.catalog);
    if (!target) return;
    setDialog((draft) => {
      draft.change = {
        model: scope.kind === "model" ? { key: scope.group.key, name: scope.group.name } : null,
        agentIds: agents.map((agent) => agent.id),
        target,
      };
      draft.open = true;
    });
  };
  const dialogAgents = createMemo((previous: readonly AgentModelsAgent[] = []) => {
    const change = dialog.change;
    if (!dialog.open || !change) return previous;
    return changeable(props.agents).filter(
      (agent) => change.agentIds.includes(agent.id) && (!change.model || agentModelKey(agent) === change.model.key),
    );
  });
  const dialogTitle = (change: PendingChange) =>
    change.model
      ? t("settings.agentModels.changeOnModel", { model: change.model.name })
      : t("settings.agentModels.change", { count: dialogAgents().length });
  const close = () =>
    setDialog((draft) => {
      draft.open = false;
    });
  return (
    <>
      <SettingsSection
        class="agent-models"
        title={t("settings.agentDefaults.agents")}
        actions={
          <>
            <Show when={props.agents.length > SEARCH_FROM}>
              <label class="server-settings-search">
                <Search aria-hidden="true" />
                <span class="sr-only">{t("agentSettings.voice.list.search")}</span>
                <Input
                  size="sm"
                  type="search"
                  placeholder={t("agentSettings.voice.list.search")}
                  value={query()}
                  onValueChange={setQuery}
                />
              </label>
            </Show>
            <ChangeAllMenu
              allLabel={allLabel()}
              groups={groups()}
              disabled={nothingToChange()}
              mount={props.menuMount}
              onPick={pick}
            />
          </>
        }
      >
        <ItemGroup class="settings-modal-card">
          <Show
            when={shown().length > 0}
            fallback={
              <Item class="settings-modal-row">
                <ItemContent>
                  <ItemDescription>{t("agentSettings.voice.list.noMatch")}</ItemDescription>
                </ItemContent>
              </Item>
            }
          >
            <For each={shown()} keyed={(agent) => agent.id}>
              {(agent) => (
                <Item class="settings-modal-row">
                  <ItemMedia>
                    <AgentFace agent={agent()} size="md" />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{agent().name}</ItemTitle>
                  </ItemContent>
                  <ItemActions>
                    <AgentModelPill agent={agent()} page={props} />
                  </ItemActions>
                </Item>
              )}
            </For>
          </Show>
        </ItemGroup>
      </SettingsSection>
      <Show when={dialog.change}>
        {(change) => (
          <ChangeDialog
            open={dialog.open}
            title={dialogTitle(change())}
            agents={dialogAgents()}
            target={change().target}
            catalog={props.catalog}
            onTargetChange={(target) =>
              setDialog((draft) => {
                if (draft.change) draft.change.target = target;
              })
            }
            onCancel={close}
            onConfirm={(agents) => {
              const { target } = change();
              close();
              if (agents.length > 0) props.onBulkChange(agents, { ...target });
            }}
          />
        )}
      </Show>
    </>
  );
}
