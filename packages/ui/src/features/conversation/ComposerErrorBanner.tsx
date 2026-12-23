import type { JSX } from "@solidjs/web";
import { createEffect } from "solid-js";
import { ComposerNotice } from "./ComposerNotice";

export function ComposerErrorBanner(props: {
  message: string;
  title?: string | undefined;
  tone?: "warning" | "danger";
  reference?: string | null | undefined;
  onShown?: (message: string) => void;
  conversationKey?: string | null;
  onDismiss: () => void;
  action?: JSX.Element;
}): JSX.Element {
  createEffect(
    () => ({ conversationKey: props.conversationKey, message: props.message, onShown: props.onShown }),
    ({ message, onShown }) => {
      onShown?.(message);
    },
  );
  return (
    <ComposerNotice
      tone={props.tone ?? "danger"}
      title={props.title}
      body={props.message}
      reference={props.reference}
      conversationKey={props.conversationKey}
      action={props.action}
      onDismiss={() => props.onDismiss()}
    />
  );
}
