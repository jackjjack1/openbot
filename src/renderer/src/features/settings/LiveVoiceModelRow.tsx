import {
  CODEX_LIVE_MODEL_NAMES,
  CODEX_LIVE_MODELS,
  type CodexLiveModel,
  isCodexLiveModel,
} from "@openbot/contracts/ipc";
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

type LiveModelChoice = CodexLiveModel | "automatic";

const LIVE_MODEL_CHOICES: LiveModelChoice[] = ["automatic", ...CODEX_LIVE_MODELS];

export function LiveVoiceModelRow(props: {
  model: CodexLiveModel | null;
  disabled: boolean;
  selectMount: HTMLElement | undefined;
  onChange: (model: CodexLiveModel | null) => void;
}) {
  const { t } = useText();
  const chosen = (): LiveModelChoice => props.model ?? "automatic";
  const name = (choice: LiveModelChoice) =>
    isCodexLiveModel(choice) ? CODEX_LIVE_MODEL_NAMES[choice] : t("settings.voice.live.modelAutomatic");
  const choose = (choice: LiveModelChoice) => {
    if (choice !== chosen()) props.onChange(isCodexLiveModel(choice) ? choice : null);
  };
  return (
    <Item class="settings-modal-row">
      <ItemContent>
        <ItemTitle id="settings-voice-live-model">{t("settings.voice.live.model")}</ItemTitle>
        <ItemDescription>{t("settings.voice.live.modelDescription")}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Select<LiveModelChoice>
          class="settings-modal-select"
          options={LIVE_MODEL_CHOICES}
          value={chosen()}
          onChange={(next) => next && choose(next)}
          disabled={props.disabled}
          placement="bottom-end"
          itemComponent={(selectProps) => (
            <SelectItem item={selectProps.item}>{name(selectProps.item.rawValue)}</SelectItem>
          )}
        >
          <SelectTrigger size="sm" aria-labelledby="settings-voice-live-model">
            <SelectValue<LiveModelChoice>>
              {(state) => {
                const choice = state.selectedOption();
                return choice && name(choice);
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent mount={props.selectMount} />
        </Select>
      </ItemActions>
    </Item>
  );
}
