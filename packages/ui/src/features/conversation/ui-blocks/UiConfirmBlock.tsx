import {
  UI_BLOCK_LIMITS,
  UI_CONFIRM_EDIT_ACTION_ID,
  type UiAction,
  type UiBlockResponse,
  type UiConfirmField,
  type UiConfirmBlock as UiConfirmSpec,
  uiConfirmPreviewEditable,
} from "@openbot/contracts/ui-blocks";
import { Button, type ButtonProps, NativeSelect, Textarea } from "@openbot/ui";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, createUniqueId, For, flush, onSettled, Show, untrack } from "solid-js";
import { useText } from "../../../text";
import { cx } from "../../../utils";
import { UiBlockCard } from "./UiBlockCard";
import { UiHoldButton } from "./UiHoldButton";
import { createBlockInteraction, type UiBlockProps } from "./ui-block-support";

export interface UiConfirmBlockProps extends UiBlockProps<UiConfirmSpec> {
  onRespond(response: UiBlockResponse, preview?: string): void;
  canEditPreview?: boolean | undefined;
  onDraftChange?: ((draft: string | undefined) => void) | undefined;
  confirmingActionId?: string | undefined;
  onConfirmingChange?: ((actionId: string | undefined) => void) | undefined;
  renderPreview?: ((markdown: string) => JSX.Element) | undefined;
  refusedActionIds?: readonly string[] | undefined;
}

function variantFor({ style }: UiAction): ButtonProps["variant"] {
  switch (style) {
    case "danger":
      return "destructive";
    case "primary":
      return "default";
    default:
      return style ?? "secondary";
  }
}

function needsHold(spec: UiConfirmSpec, action: UiAction) {
  if (action.style !== "primary") return action.style === "danger";
  return !!spec.danger || spec.confirmHold !== undefined;
}

const INLINE_ROW_COLUMNS = { wide: 56, narrow: 34 };

function textColumns(text: string): number {
  return Array.from(text).reduce((columns, character) => columns + (character >= "\u2e80" ? 2 : 1), 0);
}

function selectRowStacking(fields: readonly UiConfirmField[] = []): "always" | "narrow" | undefined {
  const selects = fields.flatMap((field) => ("select" in field ? [field] : []));
  const label = Math.max(0, ...selects.map((field) => textColumns(field.label)));
  const option = Math.max(0, ...selects.flatMap((field) => field.options.map(textColumns)));
  if (label + option > INLINE_ROW_COLUMNS.wide) return "always";
  return label + option > INLINE_ROW_COLUMNS.narrow ? "narrow" : undefined;
}

function createConfirmationFields(props: UiConfirmBlockProps) {
  const [choices, setChoices] = createSignal(new Map<string, string>());
  const stacking = createMemo(() => selectRowStacking(props.spec.fields));
  function selection(field: Extract<UiConfirmField, { select: string }>) {
    const current = props.state;
    const saved = current && current.status !== "pending" ? current.response?.values?.[field.select] : undefined;
    if (saved !== undefined) return String(saved);
    return choices().get(field.select) ?? field.options[0] ?? "";
  }

  function response(actionId: string): UiBlockResponse {
    const pairs = props.spec.fields?.flatMap((field) =>
      "select" in field ? [[field.select, selection(field)] as const] : [],
    );
    return pairs?.length ? { actionId, values: Object.fromEntries(pairs) } : { actionId };
  }

  function display(field: UiConfirmField, disabled: () => boolean) {
    if ("value" in field) return field.value;
    return (
      <NativeSelect
        value={selection(field)}
        disabled={disabled()}
        size="sm"
        aria-label={field.label}
        title={stacking() ? selection(field) : undefined}
        onChange={(event) => {
          const value = event.currentTarget.value;
          setChoices((previous) => new Map(previous).set(field.select, value));
          props.onConfirmingChange?.(undefined);
        }}
      >
        <For each={field.options}>{(text) => <option value={text}>{text}</option>}</For>
      </NativeSelect>
    );
  }
  return { response, display, stacking, changed: () => choices().size > 0 };
}

function UiConfirmPreview(props: { children: JSX.Element }) {
  const { t } = useText();
  const previewId = createUniqueId();
  const [expanded, setExpanded] = createSignal(false);
  const [clamped, setClamped] = createSignal(false);
  let preview: HTMLElement | undefined;

  function measure(): void {
    if (!preview || expanded()) return;
    setClamped(preview.scrollHeight > preview.clientHeight);
  }

  function toggle(): void {
    setExpanded((open) => !open);
    flush();
    measure();
  }

  function revealFocus(event: FocusEvent): void {
    if (!preview || expanded() || !clamped() || !(event.target instanceof Element)) return;
    if (event.target.getBoundingClientRect().bottom > preview.getBoundingClientRect().bottom) toggle();
  }

  onSettled(() => {
    if (!preview || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(preview);
    for (const child of preview.children) observer.observe(child);
    return () => observer.disconnect();
  });

  return (
    <>
      <section
        ref={(element) => (preview = element)}
        id={previewId}
        class="ui-block-preview"
        data-expanded={expanded() ? "true" : undefined}
        data-clamped={clamped() && !expanded() ? "true" : undefined}
        aria-label={t("uiBlock.confirm.previewLabel")}
        tabindex={clamped() && !expanded() ? undefined : "0"}
        onFocusIn={revealFocus}
      >
        {props.children}
      </section>
      <Show when={clamped() || expanded()}>
        <Button
          type="button"
          variant="link"
          size="xs"
          class="ui-block-preview-toggle"
          aria-expanded={expanded() ? "true" : "false"}
          aria-controls={previewId}
          onClick={toggle}
        >
          {expanded() ? t("uiBlock.confirm.hideFullPreview") : t("uiBlock.confirm.showFullPreview")}
        </Button>
      </Show>
    </>
  );
}

function countdownClock(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

export function UiConfirmBlock(props: UiConfirmBlockProps) {
  const { t } = useText();
  const { card, state, locked, frozen, respond: send } = createBlockInteraction(props);
  const fields = createConfirmationFields(props);
  const holdHint = createUniqueId();
  const refusedHint = createUniqueId();
  const [confirming, setConfirming] = createSignal<UiAction | undefined>(
    untrack(() => props.spec.actions.find((action) => action.id === props.confirmingActionId)),
  );
  const buttons = createMemo(() => props.spec.actions.toReversed());
  const refused = (action: UiAction) => props.refusedActionIds?.includes(action.id) === true;
  const holdHintVisible = () =>
    !frozen() && !confirming() && buttons().some((action) => needsHold(props.spec, action) && !refused(action));
  const refusedHintVisible = () => !frozen() && buttons().some(refused);
  const autoAnswer = () => state().autoAnswer;
  const [now, setNow] = createSignal(Date.now());
  createEffect(
    () => (frozen() ? undefined : autoAnswer()?.at),
    (at) => {
      if (!at) return;
      setNow(Date.now());
      const timer = window.setInterval(() => setNow(Date.now()), 1_000);
      return () => window.clearInterval(timer);
    },
  );
  const secondsLeft = () => {
    const at = autoAnswer()?.at;
    return at ? Math.max(0, Math.ceil((Date.parse(at) - now()) / 1_000)) : 0;
  };
  const actionLabel = (action: UiAction) => {
    const left = secondsLeft();
    if (autoAnswer()?.actionId !== action.id || left <= 0) return action.label;
    return left < 60
      ? t("uiBlock.confirm.autoActionLabel", { action: action.label, seconds: left })
      : t("uiBlock.confirm.autoActionClock", { action: action.label, time: countdownClock(left) });
  };
  const outcome = () => {
    const answered = state().outcome;
    if (!autoAnswer()?.done || !answered) return answered;
    return autoAnswer()?.allowed
      ? t("uiBlock.outcome.autoAllowed", { outcome: answered })
      : t("uiBlock.outcome.autoAnswered", { outcome: answered });
  };

  const [draft, setDraft] = createSignal<string>();
  const [sentDraft, setSentDraft] = createSignal<string>();
  const editing = () => !frozen() && draft() !== undefined;
  const blankDraft = () => editing() && !draft()?.trim();
  let editor: HTMLTextAreaElement | undefined;
  const opensEditor = (action: UiAction) =>
    action.id === UI_CONFIRM_EDIT_ACTION_ID && props.canEditPreview === true && uiConfirmPreviewEditable(props.spec);
  let pendingFocus: { actionId: string | undefined; target?: HTMLButtonElement } | undefined;

  function registerFocusTarget(button: HTMLButtonElement, actionId?: string) {
    if (pendingFocus && pendingFocus.actionId === actionId) pendingFocus.target = button;
  }

  function setConfirmation(next?: UiAction) {
    if (next && (locked() || refused(next))) return;
    pendingFocus = { actionId: next ? undefined : confirming()?.id };
    try {
      setConfirming(next);
      flush();
      props.onConfirmingChange?.(draft() === undefined && !fields.changed() ? next?.id : undefined);
      pendingFocus.target?.focus();
    } finally {
      pendingFocus = undefined;
    }
  }

  function changeDraft(value: string | undefined): void {
    setDraft(value);
    props.onDraftChange?.(value);
  }

  function startEditing(): void {
    changeDraft(props.spec.preview);
    flush();
    editor?.focus();
  }

  function respond(action: UiAction): void {
    if (locked() || blankDraft() || refused(action)) return;
    setConfirming(undefined);
    props.onConfirmingChange?.(undefined);
    if (opensEditor(action)) {
      startEditing();
      return;
    }
    const preview = draft();
    send(fields.response(action.id), (answer) => {
      setSentDraft(preview);
      props.onRespond(answer, preview);
    });
  }

  function actionControl(action: UiAction) {
    const capture = (button: HTMLButtonElement) => registerFocusTarget(button, action.id);
    const ask = () => setConfirmation(action);
    const accept = () => respond(action);
    const unavailable = () => locked() || blankDraft() || refused(action);
    return (
      <Show when={!editing() || !opensEditor(action)}>
        <Show
          when={needsHold(props.spec, action)}
          fallback={
            <Button
              size="sm"
              type="button"
              ref={capture}
              disabled={unavailable()}
              aria-describedby={refused(action) ? refusedHint : undefined}
              variant={variantFor(action)}
              onClick={() => (action.confirm ? ask() : accept())}
            >
              {actionLabel(action)}
            </Button>
          }
        >
          <UiHoldButton
            ref={capture}
            disabled={unavailable()}
            describedBy={refused(action) ? refusedHint : holdHint}
            variant={variantFor(action)}
            holdMs={props.spec.confirmHold ?? 800}
            onClickWithoutHold={ask}
            onComplete={accept}
          >
            {action.label}
          </UiHoldButton>
        </Show>
      </Show>
    );
  }
  const skip = () => (confirming() || autoAnswer() ? undefined : card.onSkip);
  const actions = () => (confirming() ? undefined : <For each={buttons()}>{actionControl}</For>);

  return (
    <UiBlockCard
      {...card}
      outcome={outcome()}
      danger={props.spec.danger}
      class={cx("ui-block-confirm", props.class)}
      actions={actions()}
      onSkip={skip()}
    >
      <Show when={props.spec.fields?.length}>
        <dl class="ui-block-fields" data-stack-selects={fields.stacking()}>
          <For each={props.spec.fields}>
            {(field) => (
              <>
                <dt>{field.label}</dt>
                <dd>{fields.display(field, locked)}</dd>
              </>
            )}
          </For>
        </dl>
      </Show>
      <Show
        when={editing()}
        fallback={
          <Show when={(state().status === "answered" ? sentDraft() : undefined) ?? props.spec.preview}>
            {(preview) => (
              <UiConfirmPreview>
                <Show when={props.renderPreview} fallback={<p class="ui-block-preview-text">{preview()}</p>}>
                  {(render) => render()(preview())}
                </Show>
              </UiConfirmPreview>
            )}
          </Show>
        }
      >
        <Textarea
          ref={(element: HTMLTextAreaElement) => {
            editor = element;
          }}
          rows={8}
          value={draft() ?? ""}
          maxlength={UI_BLOCK_LIMITS.preview}
          aria-label={t("uiBlock.confirm.previewLabel")}
          disabled={locked()}
          onValueChange={changeDraft}
        />
      </Show>
      <Show when={confirming() && !frozen()}>
        <fieldset class="ui-block-confirm-step">
          <legend class="ui-block-confirm-question">
            {t("uiBlock.confirm.prompt", { action: confirming()?.label ?? "" })}
          </legend>
          <div class="ui-block-actions">
            <Button
              size="sm"
              type="button"
              onClick={() => setConfirmation()}
              variant="secondary"
              disabled={!!props.busy}
            >
              {t("common.cancel")}
            </Button>
            <Show when={confirming()} keyed>
              {(action) => (
                <Button
                  size="sm"
                  type="button"
                  onClick={() => respond(action)}
                  disabled={locked() || refused(action)}
                  ref={registerFocusTarget}
                  variant={variantFor(action)}
                >
                  {t("uiBlock.confirm.accept")}
                </Button>
              )}
            </Show>
          </div>
        </fieldset>
      </Show>
      <Show when={refusedHintVisible()}>
        <p class="ui-block-hint" id={refusedHint}>
          {t("error.backend.uiBlockActionNotAllowed")}
        </p>
      </Show>
      <Show when={holdHintVisible()}>
        <p class="ui-block-hint" id={holdHint}>
          {t("uiBlock.confirm.holdHint")}
        </p>
      </Show>
    </UiBlockCard>
  );
}
