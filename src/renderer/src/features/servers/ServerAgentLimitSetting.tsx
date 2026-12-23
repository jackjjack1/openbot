import { HOST_AGENT_LIMIT_MAX, type HostAgentLimit, type OpenBotDesktopApi } from "@openbot/contracts/ipc";
import { AGENT_LIST_LIMIT_WITHOUT_LARGE_LISTS } from "@openbot/contracts/team-protocol/large-agent-lists-v1";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { Show } from "solid-js";
import { ServerSettingPendingControl, ServerSettingPendingLine } from "./ServerSettingPendingControl";
import { defineServerSettingStore, type RunServerSettingAction } from "./server-setting-store";

export type HostAgentLimitCalls = Pick<OpenBotDesktopApi["hostAdmin"], "getAgentLimit" | "setAgentLimit">;

export interface ServerAgentLimitOptions {
  calls?: HostAgentLimitCalls;
}

type AgentLimitChoice = "default" | `${number}`;

const AGENT_LIMIT_CHOICES: AgentLimitChoice[] = [
  "default",
  "25",
  "50",
  "150",
  "200",
  "300",
  "400",
  `${HOST_AGENT_LIMIT_MAX}`,
];

const agentLimitChoice = (limit: number | null): AgentLimitChoice => (limit === null ? "default" : `${limit}`);
const agentLimitOf = (choice: AgentLimitChoice): number | null => (choice === "default" ? null : Number(choice));
const choicesWith = (current: AgentLimitChoice): AgentLimitChoice[] =>
  AGENT_LIMIT_CHOICES.includes(current)
    ? AGENT_LIMIT_CHOICES
    : [...AGENT_LIMIT_CHOICES, current].sort((left, right) => (agentLimitOf(left) ?? 0) - (agentLimitOf(right) ?? 0));

const createSetting = defineServerSettingStore<HostAgentLimit>();

export function ServerAgentLimitSetting(
  props: ServerAgentLimitOptions & {
    serverId: string;
    disabled: boolean;
    menuMount: HTMLElement | undefined;
    run: RunServerSettingAction;
  },
) {
  const { t, format } = useText();
  const calls = (): HostAgentLimitCalls => props.calls ?? window.openbot.hostAdmin;
  const { settings, loadError, loaded, save } = createSetting({
    serverId: () => props.serverId,
    read: (serverId) => calls().getAgentLimit(serverId),
    loadFailed: () => t("server.settings.agentLimitLoadFailed"),
    run: (key, action) => props.run(key, action),
  });

  function choose(limit: number | null): void {
    const current = settings();
    if (!current || current.limit === limit) return;
    save("agentLimit", (serverId) => calls().setAgentLimit({ limit }, serverId));
  }

  const label = (choice: AgentLimitChoice) =>
    choice === "default"
      ? t("server.settings.agentLimitDefault", { count: settings()?.defaultLimit ?? 0 })
      : format.number(Number(choice));
  const description = () => {
    const error = loadError();
    if (error !== null) return error;
    const current = settings();
    return current ? t("server.settings.agentLimitDescription", { count: current.agentCount }) : null;
  };
  const allowsLargeLists = (current: HostAgentLimit) =>
    (current.limit ?? current.defaultLimit) > AGENT_LIST_LIMIT_WITHOUT_LARGE_LISTS;

  return (
    <Item>
      <ItemContent>
        <ItemTitle id="server-settings-agent-limit-label">{t("server.settings.agentLimit")}</ItemTitle>
        <Show when={description()} fallback={<ServerSettingPendingLine />}>
          {(text) => <ItemDescription>{text()}</ItemDescription>}
        </Show>
        <Show when={settings()}>
          {(current) => (
            <Show when={allowsLargeLists(current())}>
              <ItemDescription>
                {t("server.settings.agentLimitOldApps", { count: AGENT_LIST_LIMIT_WITHOUT_LARGE_LISTS })}
              </ItemDescription>
            </Show>
          )}
        </Show>
      </ItemContent>
      <Show
        when={settings()}
        fallback={
          <Show when={loadError() === null}>
            <ServerSettingPendingControl />
          </Show>
        }
      >
        {(current) => (
          <ItemActions>
            <Select<AgentLimitChoice>
              class="settings-modal-select"
              options={choicesWith(agentLimitChoice(current().limit))}
              value={agentLimitChoice(current().limit)}
              disabled={props.disabled || !loaded()}
              placement="bottom-end"
              onChange={(next) => {
                if (next) choose(agentLimitOf(next));
              }}
              itemComponent={(item) => <SelectItem item={item.item}>{label(item.item.rawValue)}</SelectItem>}
            >
              <SelectTrigger size="sm" aria-labelledby="server-settings-agent-limit-label">
                <SelectValue<AgentLimitChoice>>{() => label(agentLimitChoice(current().limit))}</SelectValue>
              </SelectTrigger>
              <SelectContent mount={props.menuMount} />
            </Select>
          </ItemActions>
        )}
      </Show>
    </Item>
  );
}
