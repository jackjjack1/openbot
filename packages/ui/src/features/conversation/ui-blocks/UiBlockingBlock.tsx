import type { UiBlockSpec } from "@openbot/contracts/ui-blocks";
import { Match, omit, Switch } from "solid-js";
import { UiChoiceBlock } from "./UiChoiceBlock";
import { UiConfirmBlock, type UiConfirmBlockProps } from "./UiConfirmBlock";
import { UiFormBlock } from "./UiFormBlock";

export interface UiBlockingBlockProps extends Omit<UiConfirmBlockProps, "spec" | "onDraftChange"> {
  spec: UiBlockSpec;
  onPreviewDraftChange?: UiConfirmBlockProps["onDraftChange"];
}

export function UiBlockingBlock(props: UiBlockingBlockProps) {
  const common = omit(
    props,
    "spec",
    "renderPreview",
    "canEditPreview",
    "onPreviewDraftChange",
    "confirmingActionId",
    "onConfirmingChange",
  );
  const form = () => props.spec.type === "form" && props.spec;
  const confirmation = () => props.spec.type === "confirm" && props.spec;
  const selection = () => (props.spec.type === "quick_replies" || props.spec.type === "choice") && props.spec;

  return (
    <Switch>
      <Match when={form()}>{(spec) => <UiFormBlock spec={spec()} {...common} />}</Match>
      <Match when={selection()}>{(spec) => <UiChoiceBlock spec={spec()} {...common} />}</Match>
      <Match when={confirmation()}>
        {(spec) => (
          <UiConfirmBlock
            spec={spec()}
            {...common}
            onDraftChange={props.onPreviewDraftChange}
            canEditPreview={props.canEditPreview}
            confirmingActionId={props.confirmingActionId}
            onConfirmingChange={props.onConfirmingChange}
            renderPreview={props.renderPreview}
          />
        )}
      </Match>
    </Switch>
  );
}
