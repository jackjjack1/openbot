import { Select, SelectContent, SelectItem, SelectPrimitive } from "@openbot/ui";
import { createSignal } from "solid-js";
import { useText } from "../../text";
import type { RoutineSelectOption } from "./routine-schedule-ui";

interface RoutineChipSelectProps {
  ariaLabel: string;
  value: string;
  options: RoutineSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean | undefined;
  valueLabel?: string | undefined;
  flexible?: boolean;
  mount?: HTMLElement | undefined;
  onClose?: () => void;
}

function isTypedCharacter(event: KeyboardEvent): boolean {
  return event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey;
}

export function RoutineChipSelect(props: RoutineChipSelectProps) {
  const { t } = useText();
  const selected = () => props.options.find((option) => option.value === props.value) ?? null;
  const [open, setOpen] = createSignal(false);
  const [typeahead, setTypeahead] = createSignal(true);
  let handlingChipKey = false;
  let strayKeyPressed = false;
  const trackChipKey = (event: KeyboardEvent) => {
    handlingChipKey = true;
    if (isTypedCharacter(event)) strayKeyPressed = true;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") strayKeyPressed = false;
    queueMicrotask(() => {
      handlingChipKey = false;
    });
  };
  const openMenu = () => {
    setTypeahead(!strayKeyPressed);
    setOpen(true);
    window.requestAnimationFrame(() =>
      document.querySelector(".routine-chip-select-content [data-selected]")?.scrollIntoView({ block: "center" }),
    );
  };
  const changeOpen = (next: boolean) => {
    if (next) {
      if (!handlingChipKey) strayKeyPressed = false;
      openMenu();
      return;
    }
    setOpen(false);
    props.onClose?.();
  };
  return (
    <Select<RoutineSelectOption>
      class={["routine-chip-select", { "routine-chip-select-flexible": props.flexible === true }]}
      options={props.options}
      value={selected()}
      optionValue="value"
      optionTextValue="label"
      disabled={props.disabled ?? false}
      sameWidth={false}
      placement="bottom-start"
      gutter={6}
      open={open()}
      disallowTypeAhead={!typeahead()}
      onOpenChange={changeOpen}
      onChange={(option) => {
        if (!option || option.value === props.value) return;
        if (handlingChipKey) {
          strayKeyPressed = true;
          queueMicrotask(openMenu);
          return;
        }
        props.onChange(option.value);
      }}
      itemComponent={(item) => <SelectItem item={item.item}>{item.item.rawValue.label}</SelectItem>}
    >
      <SelectPrimitive.Trigger
        class={["routine-chip", { "routine-chip-flexible": props.flexible === true }]}
        aria-label={props.ariaLabel}
        onKeyDown={trackChipKey}
      >
        <SelectPrimitive.Value<RoutineSelectOption> class="routine-chip-text">
          {(state) => props.valueLabel ?? state.selectedOption()?.label ?? t("routine.chip.select")}
        </SelectPrimitive.Value>
      </SelectPrimitive.Trigger>
      <SelectContent class="routine-chip-select-content" mount={props.mount} />
    </Select>
  );
}
