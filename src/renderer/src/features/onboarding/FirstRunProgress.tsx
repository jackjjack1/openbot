import { useText } from "@openbot/ui/text";
import { createMemo, For } from "solid-js";

export function FirstRunProgress(props: { position: number; total: number }) {
  const { t } = useText();
  const steps = createMemo(() => Array.from({ length: props.total }, (_, index) => index + 1));
  const current = () => Math.min(props.position, props.total);
  return (
    <div
      class="onboarding-progress"
      role="progressbar"
      aria-label={t("onboarding.progress", { step: current(), total: props.total })}
      aria-valuemin={1}
      aria-valuemax={props.total}
      aria-valuenow={current()}
    >
      <For each={steps()}>
        {(step) => <span class={step < props.position ? "is-complete" : step === props.position ? "is-active" : ""} />}
      </For>
    </div>
  );
}
