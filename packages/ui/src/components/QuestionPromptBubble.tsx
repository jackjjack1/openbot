import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  type AgentPromptQuestion,
  type AgentPromptResolution,
  MCP_ELICITATION_DECISION_QUESTION_ID,
} from "@openbot/contracts/ipc";
import { Bubble, BubbleContent, Button, CopyButton, Kbd, Questionnaire, Spinner, toast, X } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { prefersReducedMotion } from "@openbot/ui/utils";
import type { JSX } from "@solidjs/web";
import { createEffect, createStore, For, onCleanup, onSettled, Show, untrack } from "solid-js";
import {
  MarkdownInlineText,
  MarkdownMessageText,
  markdownPlainText,
} from "../features/conversation/MarkdownMessageText";
import { type SendShortcut, sendShortcutAriaKey, submitsOnEnter } from "../features/conversation/send-shortcut";

export interface QuestionPromptComposerAnswer {
  available: () => boolean;
  answer: (text: string) => boolean;
  step: () => { current: number; total: number };
}

export interface QuestionPromptBubbleProps {
  questions: AgentPromptQuestion[];
  answerLimit?: number;
  allowCustomAnswer?: boolean;
  allowEmptySelection?: boolean;
  submitLabel?: string | undefined;
  submitIcon?: () => JSX.Element;
  initialPicks?: Record<string, string[]> | undefined;
  onMultiSelectChange?: (id: string, labels: readonly string[]) => void;
  onAnswerPendingChange?: (pending: boolean) => void;
  plainText?: boolean;
  customPlaceholder?: string | undefined;
  optionIcon?: (label: string) => JSX.Element;
  optionHint?: (label: string) => string | undefined;
  customIcon?: () => JSX.Element;
  pending?: boolean;
  readOnly?: boolean;
  resolution?: AgentPromptResolution | null;
  elementRef?: (element: HTMLDivElement | undefined) => void;
  sendShortcut?: SendShortcut | undefined;
  onSubmit: (answers: Record<string, string[]>) => Promise<boolean>;
  resetOnSubmit?: boolean;
  quietSubmit?: boolean;
  onResolutionPresented?: () => void;
  onOpenLink: (url: string) => void;
  registerComposerAnswer?: ((answer: QuestionPromptComposerAnswer) => () => void) | undefined;
  drafts?: Record<string, string> | undefined;
  onDraftsChange?: ((drafts: Record<string, string> | undefined) => void) | undefined;
}

const PICK_HOLD_MS = 180;

const queuedStageFits: Array<() => (() => void) | undefined> = [];

function queueStageFit(measure: () => (() => void) | undefined): void {
  if (queuedStageFits.length === 0) {
    queueMicrotask(() => {
      const writes = queuedStageFits.splice(0).map((queued) => queued());
      for (const write of writes) write?.();
    });
  }
  queuedStageFits.push(measure);
}

function acceptsComposerAnswer(question: AgentPromptQuestion): boolean {
  return !question.isSecret && question.id !== MCP_ELICITATION_DECISION_QUESTION_ID;
}

const optionLetter = (index: number) => String.fromCharCode(65 + index);

const hasOptions = (question: AgentPromptQuestion) => (question.options?.length ?? 0) > 0;

function answerLetter(question: AgentPromptQuestion, answer: string): string | null {
  const options = question.options ?? [];
  if (options.length === 0) return null;
  const index = options.findIndex((option) => option.label === answer);
  return optionLetter(index === -1 ? options.length : index);
}

function motionDuration(element: HTMLElement, property: string, fallback: number): number {
  if (prefersReducedMotion()) return 0;
  const value = getComputedStyle(element).getPropertyValue(property).trim();
  if (value.endsWith("ms")) return Number.parseFloat(value) || fallback;
  if (value.endsWith("s")) return (Number.parseFloat(value) || fallback / 1_000) * 1_000;
  return fallback;
}

function summaryResolution(questions: AgentPromptQuestion[], answers: Record<string, string[]>): AgentPromptResolution {
  if (Object.keys(answers).length === 0) return { status: "cancelled" };
  return {
    status: "answered",
    responses: Object.fromEntries(
      questions.map((question) => {
        const values = answers[question.id] ?? [];
        if (values.length === 0) return [question.id, { status: "skipped" }];
        return [question.id, question.isSecret ? { status: "answered" } : { status: "answered", answers: [...values] }];
      }),
    ),
  };
}

function QuestionBody(props: { question: string; onOpenLink: (url: string) => void }) {
  return (
    <div class="question-prompt-body">
      <MarkdownMessageText body={props.question} agents={[]} onSelectAgent={() => {}} onOpenLink={props.onOpenLink} />
    </div>
  );
}

type PagePosition = "prev" | "current" | "next";

interface PromptState {
  step: number;
  picks: Record<string, string[]>;
  drafts: Record<string, string>;
  holding: boolean;
  submitting: boolean;
  announced: string;
  sent: AgentPromptResolution | null;
}

export function QuestionPromptBubble(props: QuestionPromptBubbleProps) {
  const { t, sourceText } = useText();
  const optionText = (question: AgentPromptQuestion, text: string) =>
    question.id === MCP_ELICITATION_DECISION_QUESTION_ID ? sourceText(text) : text;
  const total = () => props.questions.length;
  const questionLabel = (text: string) => (props.plainText ? text : markdownPlainText(text));
  const isBlockQuestion = (text: string) => !props.plainText && text.trim().includes("\n");
  const allowsText = (question: AgentPromptQuestion) => !hasOptions(question) || props.allowCustomAnswer !== false;
  const answerLimit = () => Math.min(props.answerLimit ?? INPUT_LIMITS.promptAnswerText, INPUT_LIMITS.promptAnswerText);
  const [state, setState] = createStore<PromptState>({
    step: untrack(() => (props.resolution ? props.questions.length : 0)),
    picks: untrack(() =>
      Object.fromEntries(Object.entries(props.initialPicks ?? {}).map(([id, values]) => [id, [...values]])),
    ),
    drafts: untrack(() => ({ ...props.drafts })),
    holding: false,
    submitting: false,
    announced: "",
    sent: null,
  });
  const animateEntrance = untrack(() => !props.resolution);
  let stage: HTMLDivElement | undefined;
  let card: HTMLDivElement | undefined;
  let holdTimer: number | undefined;
  let presentTimer: number | undefined;
  let resolutionPresentationPending = false;

  const resolution = () => props.resolution ?? state.sent;
  const resolved = () => resolution() !== null;
  const index = () => Math.min(state.step, Math.max(0, total() - 1));
  const busy = () => Boolean(props.readOnly || props.pending || state.submitting || resolved());
  const sending = () => Boolean(props.pending || (state.submitting && !props.quietSubmit));
  const locked = () => Boolean(props.readOnly || sending() || resolved());
  const position = (page: number): PagePosition => {
    const step = resolved() ? total() : state.step;
    return page < step ? "prev" : page === step ? "current" : "next";
  };

  function answerOf(question: AgentPromptQuestion): string[] {
    const typed = allowsText(question) ? (state.drafts[question.id]?.trim() ?? "") : "";
    const picked = state.picks[question.id] ?? [];
    if (!question.multiSelect) return typed ? [typed] : picked.slice(0, 1);
    const labels = (question.options ?? []).map((option) => option.label).filter((label) => picked.includes(label));
    return typed ? [...labels, typed] : labels;
  }

  const currentQuestion = () => props.questions[index()];
  const canGoOn = () => {
    const question = currentQuestion();
    return Boolean(question && ((question.multiSelect && props.allowEmptySelection) || answerOf(question).length > 0));
  };

  onCleanup(() => {
    window.clearTimeout(holdTimer);
    window.clearTimeout(presentTimer);
    if (resolutionPresentationPending) presentResolution();
  });

  createEffect(
    () => (state.holding || state.submitting ? props.onAnswerPendingChange : undefined),
    (notify) => {
      if (!notify) return;
      notify(true);
      return () => notify(false);
    },
  );

  createEffect(
    () => props.elementRef,
    (ref) => {
      if (!ref) return;
      ref(card);
      return () => ref(undefined);
    },
  );

  function measureStage(step = resolved() ? total() : state.step): (() => void) | undefined {
    const target = stage;
    const page = target?.children[step];
    if (!target?.isConnected || !(page instanceof HTMLElement)) return undefined;
    const height = `${Math.ceil(Number.parseFloat(getComputedStyle(page).height) || page.offsetHeight)}px`;
    return () => {
      target.style.height = height;
    };
  }

  function fitStage(step?: number) {
    measureStage(step)?.();
  }

  createEffect(
    () => props.questions,
    () => {
      if (!stage) return;
      const observer = new ResizeObserver(() => fitStage());
      for (const page of Array.from(stage.children)) observer.observe(page);
      queueStageFit(() => measureStage());
      return () => observer.disconnect();
    },
  );

  function goTo(step: number): void {
    window.clearTimeout(holdTimer);
    const next = Math.max(0, Math.min(total(), step));
    const keepFocus = stage?.closest(".question-prompt-bubble")?.contains(document.activeElement) ?? false;
    const toOption = keepFocus && document.activeElement?.matches(":focus-visible") === true;
    const question = props.questions[next];
    setState((draft) => {
      draft.holding = false;
      draft.step = next;
      draft.announced = keepFocus || !question ? "" : questionLabel(question.question);
    });
    fitStage(next);
    if (keepFocus) {
      queueMicrotask(() => {
        const page = stage?.children[next];
        const target =
          next < total() && toOption
            ? (page?.querySelector<HTMLElement>("input:checked") ?? page?.querySelector<HTMLElement>("input"))
            : null;
        (target ?? stage)?.focus({ preventScroll: true });
      });
    }
    if (next < total()) queueMicrotask(revealCardTop);
  }

  function revealCardTop(): void {
    const scroller = card && scrollingAncestor(card);
    if (card && scroller && card.getBoundingClientRect().top < scroller.getBoundingClientRect().top) {
      card.scrollIntoView({ block: "start" });
    }
  }

  function presentResolution(): void {
    if (!resolutionPresentationPending) return;
    resolutionPresentationPending = false;
    props.onResolutionPresented?.();
  }

  function reportDrafts(changed: Record<string, string>): void {
    const drafts = { ...state.drafts, ...changed };
    const typed = props.questions.flatMap((question) => {
      const text = drafts[question.id] ?? "";
      return allowsText(question) && !question.isSecret && text.trim() ? [[question.id, text] as const] : [];
    });
    props.onDraftsChange?.(typed.length > 0 ? Object.fromEntries(typed) : undefined);
  }

  async function submit(result: Record<string, string[]>): Promise<void> {
    if (busy()) return;
    window.clearTimeout(holdTimer);
    setState((draft) => {
      draft.holding = false;
      draft.submitting = true;
    });
    let completed = false;
    try {
      completed = await props.onSubmit(result);
    } catch {
      completed = false;
    }
    const reset = completed && props.resetOnSubmit;
    setState((draft) => {
      draft.submitting = false;
      if (reset) {
        draft.picks = {};
        draft.drafts = {};
      } else if (completed) draft.sent = summaryResolution(props.questions, result);
    });
    if (!completed) return;
    props.onDraftsChange?.(undefined);
    if (reset) {
      if (state.step > 0) goTo(0);
      return;
    }
    resolutionPresentationPending = true;
    goTo(total());
    const duration = stage ? motionDuration(stage, "--page-slide-dur", 250) : 0;
    presentTimer = window.setTimeout(presentResolution, duration);
  }

  function goOn(page: number, values?: string[]): void {
    window.clearTimeout(holdTimer);
    if (busy()) return;
    if (page < total() - 1) {
      goTo(page + 1);
      return;
    }
    void submit(
      Object.fromEntries(
        props.questions.map((question, questionIndex) => [
          question.id,
          questionIndex === page && values ? values : answerOf(question),
        ]),
      ),
    );
  }

  function choose(question: AgentPromptQuestion, page: number, label: string): void {
    if (busy()) return;
    if (question.multiSelect) {
      const picked = state.picks[question.id] ?? [];
      const next = picked.includes(label) ? picked.filter((value) => value !== label) : [...picked, label];
      setState((draft) => {
        draft.picks[question.id] = next;
      });
      props.onMultiSelectChange?.(question.id, next);
      return;
    }
    setState((draft) => {
      draft.holding = true;
      draft.picks[question.id] = [label];
      draft.drafts[question.id] = "";
    });
    reportDrafts({ [question.id]: "" });
    window.clearTimeout(holdTimer);
    holdTimer = window.setTimeout(() => goOn(page, [label]), PICK_HOLD_MS);
  }

  function type(question: AgentPromptQuestion, value: string): void {
    window.clearTimeout(holdTimer);
    setState((draft) => {
      draft.holding = false;
      draft.drafts[question.id] = value;
      if (!question.multiSelect && value.trim()) draft.picks[question.id] = [];
    });
    reportDrafts({ [question.id]: value });
  }

  function skip(page: number): void {
    const question = props.questions[page];
    if (!question || busy()) return;
    setState((draft) => {
      draft.picks[question.id] = [];
      draft.drafts[question.id] = "";
    });
    reportDrafts({ [question.id]: "" });
    if (question.multiSelect) props.onMultiSelectChange?.(question.id, []);
    goOn(page, []);
  }

  function composerAnswerAvailable(): boolean {
    const question = currentQuestion();
    return Boolean(
      question && state.step < total() && allowsText(question) && acceptsComposerAnswer(question) && !busy(),
    );
  }

  function answerFromComposer(text: string): boolean {
    const page = index();
    const question = props.questions[page];
    const value = text.trim();
    if (!question || !value || value.length > answerLimit() || !composerAnswerAvailable()) return false;
    const picked = question.multiSelect
      ? (question.options ?? []).map((option) => option.label).filter((label) => answerOf(question).includes(label))
      : [];
    type(question, value);
    goOn(page, [...picked, value]);
    return true;
  }

  onSettled(() =>
    props.registerComposerAnswer?.({
      available: composerAnswerAvailable,
      answer: answerFromComposer,
      step: () => ({ current: index() + 1, total: total() }),
    }),
  );

  function handleShortcut(event: KeyboardEvent, question: AgentPromptQuestion, page: number): void {
    if (busy() || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLTextAreaElement) return;
    if (target instanceof HTMLInputElement && target.type !== "radio" && target.type !== "checkbox") return;
    if (target instanceof Element && target.closest("a, button")) return;
    const options = question.options ?? [];
    if (event.key === "Enter") {
      event.preventDefault();
      if (target instanceof HTMLInputElement && target.type === "radio" && !target.checked)
        choose(question, page, target.value);
      else if (canGoOn()) goOn(page);
      return;
    }
    if (moveChoiceFocus(event)) return;
    if (event.key.length !== 1) return;
    if (props.optionIcon) {
      if (allowsText(question) && event.key !== " ") customInput(event)?.focus();
      return;
    }
    const optionIndex = event.key.toUpperCase().charCodeAt(0) - 65;
    const option = options[optionIndex];
    if (option) {
      event.preventDefault();
      choose(question, page, option.label);
    } else if (allowsText(question) && options.length > 0 && optionIndex === options.length) {
      event.preventDefault();
      customInput(event)?.focus();
    }
  }

  function customInput(event: KeyboardEvent): HTMLInputElement | null {
    const page = event.currentTarget;
    return page instanceof HTMLElement ? page.querySelector<HTMLInputElement>(".question-prompt-custom-input") : null;
  }

  function handleCustomKey(event: KeyboardEvent, question: AgentPromptQuestion, page: number): void {
    if (event.isComposing || event.keyCode === 229) return;
    if (!submitsOnEnter(event, props.sendShortcut, "single")) return;
    event.preventDefault();
    if (answerOf(question).length > 0) goOn(page);
  }

  function isPicked(question: AgentPromptQuestion, label: string): boolean {
    if (allowsText(question) && !question.multiSelect && state.drafts[question.id]?.trim()) return false;
    return state.picks[question.id]?.includes(label) ?? false;
  }

  const detail = (question: AgentPromptQuestion) =>
    question.detail ?? (question.multiSelect ? t("prompt.question.chooseAll") : undefined);

  function givenAnswer(question: AgentPromptQuestion): string {
    const values = answerOf(question);
    if (values.length === 0) return t("prompt.question.skipped");
    return question.isSecret ? t("prompt.question.privateAnswer") : values.join(", ");
  }

  function QuestionText(textProps: { question: string }) {
    return (
      <Show when={!props.plainText} fallback={textProps.question}>
        <MarkdownInlineText
          body={textProps.question}
          agents={[]}
          onSelectAgent={() => {}}
          onOpenLink={props.onOpenLink}
        />
      </Show>
    );
  }

  function QuestionPage(pageProps: { question: AgentPromptQuestion; page: number }) {
    const question = () => pageProps.question;
    const choices = () => hasOptions(question());
    const placeholder = () => {
      if (question().isSecret) return t("prompt.question.privatePlaceholder");
      return choices()
        ? (props.customPlaceholder ?? t("prompt.question.somethingElse"))
        : t("prompt.question.typeAnswer");
    };
    return (
      <section
        class="question-prompt-page"
        data-pos={position(pageProps.page)}
        inert={position(pageProps.page) !== "current"}
        aria-hidden={position(pageProps.page) !== "current" ? "true" : undefined}
        aria-label={questionLabel(question().question)}
        onKeyDown={(event) => handleShortcut(event, question(), pageProps.page)}
      >
        <Show when={pageProps.page > 0}>
          <ul class="question-prompt-given">
            <For each={props.questions.slice(0, pageProps.page)}>
              {(earlier) => (
                <li class="question-prompt-given-answer">
                  <span>{questionLabel(earlier.question)}</span>
                  <span class="question-prompt-given-value">{givenAnswer(earlier)}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <header class="question-prompt-header">
          <Show
            when={!isBlockQuestion(question().question)}
            fallback={<QuestionBody question={question().question} onOpenLink={props.onOpenLink} />}
          >
            <Questionnaire.Title class="question-prompt-title">
              <QuestionText question={question().question} />
            </Questionnaire.Title>
          </Show>
          <Show when={detail(question())}>
            {(text) => <Questionnaire.Description class="question-prompt-detail">{text()}</Questionnaire.Description>}
          </Show>
        </header>
        <Questionnaire.Choices
          class="question-prompt-options"
          role={choices() ? (question().multiSelect ? "group" : "radiogroup") : undefined}
          aria-label={choices() ? questionLabel(question().question) : undefined}
        >
          <For each={question().options ?? []}>
            {(option, optionIndex) => (
              <Questionnaire.Choice
                class="question-prompt-option"
                title={props.optionHint?.(option.label)}
                name={question().id}
                value={option.label}
                multiple={question().multiSelect === true}
                showCheckbox={Boolean(props.optionIcon)}
                data-avatar-hover={props.optionIcon ? "" : undefined}
                checked={isPicked(question(), option.label)}
                disabled={locked()}
                onChange={(value) => choose(question(), pageProps.page, value)}
              >
                <Show
                  when={props.optionIcon}
                  fallback={
                    <Kbd class="question-prompt-letter" aria-hidden="true">
                      {optionLetter(optionIndex())}
                    </Kbd>
                  }
                >
                  {(icon) => (
                    <span class="question-prompt-icon" aria-hidden="true">
                      {icon()(option.label)}
                    </span>
                  )}
                </Show>
                <span class="question-prompt-option-text">
                  <span class="question-prompt-option-label">{optionText(question(), option.label)}</span>
                  <Show when={option.description}>
                    <span class="question-prompt-option-description">{optionText(question(), option.description)}</span>
                  </Show>
                </span>
              </Questionnaire.Choice>
            )}
          </For>
          <Show when={allowsText(question())}>
            <label
              class={choices() ? "question-prompt-option question-prompt-custom" : "question-prompt-open"}
              data-checked={choices() && state.drafts[question().id]?.trim() ? "" : undefined}
            >
              <Show when={choices()}>
                <Show
                  when={props.customIcon}
                  fallback={
                    <Kbd class="question-prompt-letter" aria-hidden="true">
                      {optionLetter(question().options?.length ?? 0)}
                    </Kbd>
                  }
                >
                  {(icon) => (
                    <span class="question-prompt-icon" aria-hidden="true">
                      {icon()()}
                    </span>
                  )}
                </Show>
              </Show>
              <Questionnaire.Input
                class={choices() ? "question-prompt-custom-input" : undefined}
                type={question().isSecret ? "password" : "text"}
                value={state.drafts[question().id] ?? ""}
                placeholder={placeholder()}
                aria-label={t("prompt.question.customAnswerFor", { question: questionLabel(question().question) })}
                aria-keyshortcuts={sendShortcutAriaKey(props.sendShortcut ?? "enter")}
                maxlength={answerLimit()}
                disabled={locked()}
                onValueChange={(value) => type(question(), value)}
                onKeyDown={(event) => handleCustomKey(event, question(), pageProps.page)}
              />
            </label>
          </Show>
        </Questionnaire.Choices>
      </section>
    );
  }

  function summaryRows(question: AgentPromptQuestion): Array<{ letter: string | null; text: string }> | null {
    const current = resolution();
    if (current?.status !== "answered") return null;
    const response = current.responses[question.id];
    if (!response || response.status === "skipped") return null;
    const custom = hasOptions(question) ? optionLetter(question.options?.length ?? 0) : null;
    if (question.isSecret || !response.answers) return [{ letter: custom, text: t("prompt.question.privateAnswer") }];
    if (response.answers.length === 0) return null;
    return response.answers.map((answer) => ({
      letter: answerLetter(question, answer),
      text: optionText(question, answer),
    }));
  }

  function unsentAnswer(question: AgentPromptQuestion): string {
    const closed = props.resolution;
    if (!closed || closed.status === "answered" || question.isSecret) return "";
    return props.drafts?.[question.id]?.trim() ?? "";
  }

  const statusTitle = () => {
    const closed = resolution();
    if (closed?.status === "cancelled")
      return t(closed.closedBy === "message" ? "status.agent.uiBlockClosedByMessage" : "prompt.question.cancelled");
    if (closed?.status === "expired") return t("prompt.question.expired");
    return t("prompt.question.answersSent");
  };

  function ClosedOptions(optionsProps: { question: AgentPromptQuestion }) {
    return (
      <Show when={optionsProps.question.options?.length}>
        <ul class="question-prompt-answers">
          <For each={optionsProps.question.options}>
            {(option, optionIndex) => (
              <li class="question-prompt-answer question-prompt-answer-closed">
                <Kbd class="question-prompt-letter" aria-hidden="true">
                  {optionLetter(optionIndex())}
                </Kbd>
                {optionText(optionsProps.question, option.label)}
              </li>
            )}
          </For>
        </ul>
      </Show>
    );
  }

  function ClosedAnswer(answerProps: { question: AgentPromptQuestion }) {
    return (
      <>
        <ClosedOptions question={answerProps.question} />
        <Show when={unsentAnswer(answerProps.question)}>
          {(text) => (
            <div class="question-prompt-answer question-prompt-answer-unsent">
              <span>{text()}</span>
              <CopyButton
                iconOnly
                value={text()}
                label={t("prompt.question.copyUnsent")}
                title={t("prompt.question.copyUnsent")}
                onCopyError={() => toast.error(t("app.clipboard.copyFailed"))}
              />
            </div>
          )}
        </Show>
      </>
    );
  }

  function Summary() {
    return (
      <section
        class="question-prompt-page question-prompt-summary"
        data-pos={position(total())}
        inert={!resolved()}
        aria-label={resolved() ? statusTitle() : undefined}
      >
        <Show when={resolved()}>
          <Show
            when={resolution()?.status === "answered"}
            fallback={
              <p class="question-prompt-closed" role="status">
                <X aria-hidden="true" />
                {statusTitle()}
              </p>
            }
          >
            <p class="sr-only" role="status">
              {statusTitle()}
            </p>
          </Show>
          <For each={props.questions}>
            {(question) => (
              <section class="question-prompt-section" aria-label={questionLabel(question.question)}>
                <Show
                  when={!isBlockQuestion(question.question)}
                  fallback={<QuestionBody question={question.question} onOpenLink={props.onOpenLink} />}
                >
                  <h2 class="question-prompt-title">
                    <QuestionText question={question.question} />
                  </h2>
                </Show>
                <Show when={resolution()?.status === "answered"} fallback={<ClosedAnswer question={question} />}>
                  <Show
                    when={summaryRows(question)}
                    fallback={
                      <p class="question-prompt-answer question-prompt-answer-skipped">
                        <Kbd class="question-prompt-letter" aria-hidden="true">
                          –
                        </Kbd>
                        {t("prompt.question.skipped")}
                      </p>
                    }
                  >
                    {(rows) => (
                      <ul class="question-prompt-answers">
                        <For each={rows()}>
                          {(row) => (
                            <li class="question-prompt-answer" data-plain={row.letter ? undefined : ""}>
                              <Show when={row.letter}>
                                {(letter) => (
                                  <Kbd class="question-prompt-letter" data-answered="" aria-hidden="true">
                                    {letter()}
                                  </Kbd>
                                )}
                              </Show>
                              {row.text}
                            </li>
                          )}
                        </For>
                      </ul>
                    )}
                  </Show>
                </Show>
              </section>
            )}
          </For>
        </Show>
      </section>
    );
  }

  return (
    <Bubble
      ref={card}
      variant="muted"
      class="question-prompt-bubble"
      data-state={resolved() ? "done" : locked() ? "pending" : "idle"}
      data-entrance={animateEntrance ? "" : undefined}
    >
      <BubbleContent>
        <Show
          when={total() > 0}
          fallback={
            <section class="question-prompt-empty" aria-label={t("prompt.question.label")}>
              <strong>{t("prompt.question.emptyTitle")}</strong>
              <span>{t("prompt.question.emptyBody")}</span>
            </section>
          }
        >
          <Questionnaire.Root
            class="question-prompt-form"
            current={index() + 1}
            total={total()}
            disabled={locked()}
            aria-label={t("prompt.question.label")}
            onPrevious={() => goTo(index() - 1)}
            onSkip={() => skip(index())}
            onCancel={() => void submit({})}
            onSubmit={(event) => event.preventDefault()}
          >
            <Show when={!resolved()}>
              <Questionnaire.Cancel
                size="icon-xs"
                class="question-prompt-cancel"
                aria-label={t("prompt.question.cancel")}
                title={t("prompt.question.cancel")}
              >
                <X aria-hidden="true" />
              </Questionnaire.Cancel>
            </Show>
            <p class="sr-only" aria-live="polite">
              {resolved() ? "" : state.announced}
            </p>
            <div ref={stage} class="question-prompt-stage" tabindex="-1">
              <For each={props.questions}>{(question, page) => <QuestionPage question={question} page={page()} />}</For>
              <Summary />
            </div>
            <div
              class="question-prompt-fold"
              data-open={resolved() ? "false" : "true"}
              inert={resolved()}
              aria-hidden={resolved() ? "true" : undefined}
            >
              <div class="question-prompt-fold-inner">
                <footer class="question-prompt-footer">
                  <Show when={total() > 1}>
                    <Questionnaire.Progress class="question-prompt-progress">
                      <For each={props.questions}>
                        {(_question, dot) => (
                          <span
                            class="question-prompt-dot"
                            data-state={dot() < index() ? "done" : dot() === index() ? "current" : "next"}
                          />
                        )}
                      </For>
                      <span class="question-prompt-position" aria-hidden="true">
                        {t("app.questionnaire.step", { current: index() + 1, total: total() })}
                      </span>
                    </Questionnaire.Progress>
                  </Show>
                  <span class="question-prompt-actions">
                    <Show when={index() > 0}>
                      <Questionnaire.Previous variant="secondary" size="sm" class="question-prompt-pill">
                        {t("common.back")}
                      </Questionnaire.Previous>
                    </Show>
                    <Questionnaire.Skip variant="secondary" size="sm" class="question-prompt-pill">
                      {t("prompt.question.skip")}
                    </Questionnaire.Skip>
                    <Button
                      type="button"
                      size="sm"
                      class="question-prompt-pill"
                      disabled={locked() || !canGoOn()}
                      onClick={() => goOn(index())}
                    >
                      <Show
                        when={sending()}
                        fallback={
                          <>
                            {index() === total() - 1
                              ? (props.submitLabel ?? t("common.done"))
                              : t("prompt.question.next")}
                            {props.submitIcon?.()}
                          </>
                        }
                      >
                        <Spinner size="sm" />
                        {t("common.sending")}
                      </Show>
                    </Button>
                  </span>
                </footer>
              </div>
            </div>
          </Questionnaire.Root>
        </Show>
      </BubbleContent>
    </Bubble>
  );
}

function scrollingAncestor(element: HTMLElement): HTMLElement | undefined {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return undefined;
}

const CHOICE_FOCUS_STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

function moveChoiceFocus(event: KeyboardEvent): boolean {
  const step = CHOICE_FOCUS_STEP[event.key];
  const target = event.target;
  if (!step || !(event.currentTarget instanceof HTMLElement)) return false;
  const choices = [...event.currentTarget.querySelectorAll<HTMLInputElement>(".question-prompt-options input")];
  if (target !== event.currentTarget && !(target instanceof HTMLInputElement)) return false;
  const next =
    target instanceof HTMLInputElement ? choices[choices.indexOf(target) + step] : choices.at(step > 0 ? 0 : -1);
  event.preventDefault();
  next?.focus();
  return true;
}
