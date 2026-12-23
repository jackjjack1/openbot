import { type HostSkillLearning, isSkillLearningMode, type OpenBotDesktopApi } from "@openbot/contracts/ipc";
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

export type HostSkillLearningCalls = Pick<OpenBotDesktopApi["hostAdmin"], "getSkillLearning" | "setSkillLearning">;

export interface ServerSkillLearningOptions {
  calls?: HostSkillLearningCalls;
}

const createSetting = defineServerSettingStore<HostSkillLearning>();

export function ServerSkillLearningSetting(
  props: ServerSkillLearningOptions & {
    serverId: string;
    disabled: boolean;
    menuMount: HTMLElement | undefined;
    run: RunServerSettingAction;
  },
) {
  const { t } = useText();
  const calls = (): HostSkillLearningCalls => props.calls ?? window.openbot.hostAdmin;
  const { settings, loadError, save } = createSetting({
    serverId: () => props.serverId,
    read: (serverId) => calls().getSkillLearning(serverId),
    loadFailed: () => t("server.settings.skillLearningLoadFailed"),
    run: (key, action) => props.run(key, action),
  });

  function label(mode: string | null): string {
    if (mode === null) return "";
    if (!isSkillLearningMode(mode)) return mode;
    if (mode === "automatic") return t("server.settings.skillLearningAutomatic");
    if (mode === "ask") return t("server.settings.skillLearningAsk");
    return t("server.settings.skillLearningOff");
  }

  function choose(mode: string | null): void {
    const current = settings();
    if (mode === null || !current || mode === current.mode) return;
    save("skillLearning", (serverId) => calls().setSkillLearning(mode, serverId));
  }

  return (
    <Item>
      <ItemContent>
        <ItemTitle id="server-settings-skill-learning-label">{t("server.settings.skillLearning")}</ItemTitle>
        <ItemDescription>{loadError() ?? t("server.settings.skillLearningDescription")}</ItemDescription>
      </ItemContent>
      <Show when={settings()}>
        {(current) => (
          <ItemActions>
            <Select<string>
              class="settings-modal-select"
              options={
                current().choices.includes(current().mode) ? current().choices : [current().mode, ...current().choices]
              }
              value={current().mode}
              disabled={props.disabled}
              placement="bottom-end"
              onChange={choose}
              itemComponent={(item) => <SelectItem item={item.item}>{label(item.item.rawValue)}</SelectItem>}
            >
              <SelectTrigger size="sm" aria-labelledby="server-settings-skill-learning-label">
                <SelectValue<string>>{(state) => label(state.selectedOption() ?? null)}</SelectValue>
              </SelectTrigger>
              <SelectContent mount={props.menuMount} />
            </Select>
          </ItemActions>
        )}
      </Show>
    </Item>
  );
}
