import type { HostBrowsingMemory, OpenBotDesktopApi } from "@openbot/contracts/ipc";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle, Switch } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { Show } from "solid-js";
import { defineServerSettingStore, type RunServerSettingAction } from "./server-setting-store";

export type HostBrowsingMemoryCalls = Pick<OpenBotDesktopApi["hostAdmin"], "getBrowsingMemory" | "setBrowsingMemory">;

export interface ServerBrowsingMemoryOptions {
  calls?: HostBrowsingMemoryCalls;
}

const createSetting = defineServerSettingStore<HostBrowsingMemory>();

export function ServerBrowsingMemorySetting(
  props: ServerBrowsingMemoryOptions & {
    serverId: string;
    disabled: boolean;
    run: RunServerSettingAction;
  },
) {
  const { t } = useText();
  const calls = (): HostBrowsingMemoryCalls => props.calls ?? window.openbot.hostAdmin;
  const { settings, loadError, save } = createSetting({
    serverId: () => props.serverId,
    read: (serverId) => calls().getBrowsingMemory(serverId),
    loadFailed: () => t("server.settings.browsingMemoryLoadFailed"),
    run: (key, action) => props.run(key, action),
  });

  function change(enabled: boolean): void {
    const current = settings();
    if (!current || enabled === current.enabled) return;
    save("browsingMemory", (serverId) => calls().setBrowsingMemory(enabled, serverId));
  }

  return (
    <Item>
      <ItemContent>
        <ItemTitle id="server-settings-browsing-memory-label">{t("server.settings.browsingMemory")}</ItemTitle>
        <ItemDescription>{loadError() ?? t("server.settings.browsingMemoryDescription")}</ItemDescription>
      </ItemContent>
      <Show when={settings()}>
        {(current) => (
          <ItemActions>
            <Switch
              checked={current().enabled}
              disabled={props.disabled}
              onChange={change}
              aria-labelledby="server-settings-browsing-memory-label"
            />
          </ItemActions>
        )}
      </Show>
    </Item>
  );
}
