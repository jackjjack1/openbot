import type { JSX } from "@solidjs/web";
import { createEffect, omit } from "solid-js";
import { colorLuminance } from "./color-luminance";
import { Check } from "./icons";
import { cx } from "./utils";

export interface CheckboxProps extends JSX.InputHTMLAttributes<HTMLInputElement> {
  class?: string;
  mixed?: boolean | undefined;
  tint?: string | undefined;
}

const DARK_MARK_CONTRAST = 4;

function markOn(tint: string): "dark" | "light" {
  return (colorLuminance(tint) + 0.05) / 0.05 >= DARK_MARK_CONTRAST ? "dark" : "light";
}

export function Checkbox(props: CheckboxProps): JSX.Element {
  const local = props;
  const others = omit(props, "class", "type", "mixed", "tint");
  let root: HTMLSpanElement | undefined;
  createEffect(
    () => local.mixed === true,
    (mixed) => {
      const input = root?.querySelector("input");
      if (input) input.indeterminate = mixed;
    },
  );
  return (
    <span
      ref={root}
      class={cx("ui-checkbox", local.class)}
      data-tint-mark={local.tint ? markOn(local.tint) : undefined}
      style={local.tint ? { "--ui-checkbox-tint": local.tint } : undefined}
    >
      <input class="ui-checkbox-input" type="checkbox" data-cuelume-toggle="" {...others} />
      <span class="ui-checkbox-visual" aria-hidden="true">
        <Check />
      </span>
    </span>
  );
}
