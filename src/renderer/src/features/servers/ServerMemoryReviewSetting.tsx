import type { HostMemoryReview, OpenBotDesktopApi } from "@openbot/contracts/ipc";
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

export type HostMemoryReviewCalls = Pick<OpenBotDesktopApi["hostAdmin"], "getMemoryReview" | "setMemoryReview">;

export interface ServerMemoryReviewOptions {
  calls?: HostMemoryReviewCalls;
}

const createSetting = defineServerSettingStore<HostMemoryReview>();

export function ServerMemoryReviewSetting(
  props: ServerMemoryReviewOptions & {
    serverId: string;
    disabled: boolean;
    menuMount: HTMLElement | undefined;
    run: RunServerSettingAction;
  },
) {
  const { t } = useText();
  const calls = (): HostMemoryReviewCalls => props.calls ?? window.openbot.hostAdmin;
  const { settings, loadError, save } = createSetting({
    serverId: () => props.serverId,
    read: (serverId) => calls().getMemoryReview(serverId),
    loadFailed: () => t("server.settings.memoryReviewLoadFailed"),
    run: (key, action) => props.run(key, action),
  });

  const label = (interval: number | null) =>
    interval === null
      ? ""
      : interval === 0
        ? t("server.settings.memoryReviewOff")
        : t("server.settings.memoryReviewTurns", { count: interval });

  function choose(interval: number | null): void {
    const current = settings();
    if (interval === null || !current || interval === current.interval) return;
    save("memoryReview", (serverId) => calls().setMemoryReview(interval, serverId));
  }

  return (
    <Item>
      <ItemContent>
        <ItemTitle id="server-settings-memory-review-label">{t("server.settings.memoryReview")}</ItemTitle>
        <ItemDescription>{loadError() ?? t("server.settings.memoryReviewDescription")}</ItemDescription>
      </ItemContent>
      <Show when={settings()}>
        {(current) => (
          <ItemActions>
            <Select<number>
              class="settings-modal-select"
              options={
                current().choices.includes(current().interval)
                  ? current().choices
                  : [current().interval, ...current().choices]
              }
              value={current().interval}
              disabled={props.disabled}
              placement="bottom-end"
              onChange={choose}
              itemComponent={(item) => <SelectItem item={item.item}>{label(item.item.rawValue)}</SelectItem>}
            >
              <SelectTrigger size="sm" aria-labelledby="server-settings-memory-review-label">
                <SelectValue<number>>{(state) => label(state.selectedOption() ?? null)}</SelectValue>
              </SelectTrigger>
              <SelectContent mount={props.menuMount} />
            </Select>
          </ItemActions>
        )}
      </Show>
    </Item>
  );
}
