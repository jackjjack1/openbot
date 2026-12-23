import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { CircleCheck, CircleDot, TriangleAlert } from "../../icons";
import { Spinner } from "../../surface";

export type StepStatus = "done" | "active" | "failed" | "pending";

export function StepIcon(props: { status: StepStatus }): JSX.Element {
  return (
    <Show when={props.status !== "active"} fallback={<Spinner />}>
      <Show when={props.status !== "done"} fallback={<CircleCheck />}>
        <Show when={props.status === "failed"} fallback={<CircleDot />}>
          <TriangleAlert />
        </Show>
      </Show>
    </Show>
  );
}

export function formatElapsed(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
