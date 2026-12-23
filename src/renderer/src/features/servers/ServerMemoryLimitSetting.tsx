import type { HostAgentMemoryLimit, OpenBotDesktopApi } from "@openbot/contracts/ipc";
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
import { defineServerSettingStore, type RunServerSettingAction } from "./server-setting-store";

export type HostMemoryLimitCalls = Pick<OpenBotDesktopApi["hostAdmin"], "getAgentMemoryLimit" | "setAgentMemoryLimit">;

export interface ServerMemoryLimitOptions {
  calls?: HostMemoryLimitCalls;
}

const createSetting = defineServerSettingStore<HostAgentMemoryLimit>();

export function ServerMemoryLimitSetting(
  props: ServerMemoryLimitOptions & {
    serverId: string;
    disabled: boolean;
    menuMount: HTMLElement | undefined;
    run: RunServerSettingAction;
  },
) {
  const { t } = useText();
  const calls = (): HostMemoryLimitCalls => props.calls ?? window.openbot.hostAdmin;
  const { settings, loadError, save } = createSetting({
    serverId: () => props.serverId,
    read: (serverId) => calls().getAgentMemoryLimit(serverId),
    loadFailed: () => t("server.settings.memoryLimitLoadFailed"),
    run: (key, action) => props.run(key, action),
  });

  function choose(limit: number | null): void {
    const current = settings();
    if (limit === null || !current || limit === current.limit) return;
    save("memoryLimit", (serverId) => calls().setAgentMemoryLimit(limit, serverId));
  }

  return (
    <Item>
      <ItemContent>
        <ItemTitle id="server-settings-memory-limit-label">{t("server.settings.memoryLimit")}</ItemTitle>
        <ItemDescription>{loadError() ?? t("server.settings.memoryLimitDescription")}</ItemDescription>
      </ItemContent>
      <Show when={settings()}>
        {(current) => (
          <ItemActions>
            <Select<number>
              class="settings-modal-select"
              options={
                current().choices.includes(current().limit)
                  ? current().choices
                  : [current().limit, ...current().choices]
              }
              value={current().limit}
              disabled={props.disabled}
              placement="bottom-end"
              onChange={choose}
              itemComponent={(item) => <SelectItem item={item.item}>{String(item.item.rawValue)}</SelectItem>}
            >
              <SelectTrigger size="sm" aria-labelledby="server-settings-memory-limit-label">
                <SelectValue<number>>{(state) => String(state.selectedOption() ?? "")}</SelectValue>
              </SelectTrigger>
              <SelectContent mount={props.menuMount} />
            </Select>
          </ItemActions>
        )}
      </Show>
    </Item>
  );
}
