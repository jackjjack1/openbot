import { OPENBOT_MARK } from "@norbert_bodziony/bloub/openbot/appearance";
import { PlatformLogo, ProviderLogo } from "@openbot/brand";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AgentProviderId } from "@openbot/contracts/ipc";
import {
  ArrowLeft,
  ArrowRight,
  Bubble,
  BubbleContent,
  BubbleGroup,
  Button,
  CalendarClock,
  ChartNoAxesColumnIncreasing,
  Clock3,
  ErrorReference,
  Gift,
  Input,
  Mail,
  Pencil,
  PencilLine,
  Spinner,
  Store,
  UsersRound,
} from "@openbot/ui";
import { createScrollFades } from "@openbot/ui/components/createScrollFades";
import { QuestionPromptBubble } from "@openbot/ui/components/QuestionPromptBubble";
import { TypingDots } from "@openbot/ui/components/TypingDots";
import type { MobileConnectActions } from "@openbot/ui/features/settings/stores/mobile-connect-store";
import { useText } from "@openbot/ui/text";
import { prefersReducedMotion } from "@openbot/ui/utils";
import type { JSX } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  createStore,
  deep,
  onCleanup,
  onSettled,
  Show,
  untrack,
} from "solid-js";
import { createFirstRunPhone, FirstRunPhone } from "./FirstRunPhone";
import { FirstRunProgress } from "./FirstRunProgress";
import { FirstRunScene } from "./FirstRunScene";
import { createFirstRunSuggestions } from "./FirstRunSuggestions";
import { GUIDE_NAME } from "./first-run-agents";
import {
  type FirstRunAnswers,
  type FirstRunChatStep,
  type FirstRunDraft,
  type FirstRunPick,
  type FirstRunPlan,
  firstRunGoals,
  firstRunPages,
  firstRunQuestion,
  firstRunQuestions,
  goalLabels,
  isSetupStarted,
  type PickStep,
  pickLabel,
  type SetupQuestion,
  setupQuestions,
} from "./first-run-profile";
import { firstRunTransition } from "./first-run-transition";
import { onboardingPort } from "./onboarding-port";

interface FirstRunChatPlan {
  connected: boolean;
  choosing: boolean;
  provider: string;
  consent: () => JSX.Element;
  card: () => JSX.Element;
  actions?: () => JSX.Element;
  downloading: boolean;
  progress: number | null;
  onChoose: (choice: FirstRunPlan, continued: boolean) => void;
}

const TYPING_MS = 360;

interface FirstRunChatProps {
  initialName: string;
  historyProvider?: AgentProviderId | null | undefined;
  plan?: FirstRunChatPlan;
  mobileConnect: MobileConnectActions;
  emailAvailable: boolean;
  routinesAvailable: boolean;
  crmAvailable: boolean;
  saveStatus?: string | undefined;
  busy: boolean;
  hidden?: boolean;
  error: string;
  reference: string | null;
  onClearError?: () => void;
  onStep?: (step: FirstRunChatStep) => void;
  draft?: FirstRunDraft | undefined;
  onDraft?: ((draft: FirstRunDraft) => void) | undefined;
  onBack: () => void;
  onFinish: (answers?: FirstRunAnswers) => void;
}

interface ChatState extends FirstRunDraft {
  typing: boolean;
}

interface Exchange {
  question: string;
  answer: string;
  reply: string | undefined;
}

function sameExchange(before: Exchange | undefined, after: Exchange | undefined): boolean {
  return before?.question === after?.question && before?.answer === after?.answer && before?.reply === after?.reply;
}

type SavedPlace = Pick<FirstRunDraft, "step" | "detail">;

function savedPlace(draft: FirstRunDraft | undefined): SavedPlace | undefined {
  return isSetupStarted(draft) ? { step: draft.step, detail: draft.detail } : undefined;
}

function SetupDownload(props: { progress: number | null }) {
  const { t, format } = useText();
  const percent = () => (props.progress === null ? null : Math.min(100, Math.max(0, props.progress)));
  return (
    <div class="setup-download">
      <Spinner size="sm" />
      <span role="status">{t("onboarding.launch.downloading")}</span>
      <Show when={percent()}>{(value) => <strong>{format.percent(value() / 100)}</strong>}</Show>
    </div>
  );
}

function SetupReply(props: { text: string; user?: boolean; typing?: boolean }) {
  const variant = () => (props.user ? "default" : "muted");
  const align = () => (props.user ? "end" : "start");
  const style = () =>
    props.user
      ? {
          "--openbot-surface-light": OPENBOT_MARK.color,
          "--openbot-text-on-light": "var(--openbot-paper-text)",
        }
      : undefined;
  return (
    <Bubble
      variant={variant()}
      align={align()}
      style={style()}
      class={props.typing !== undefined ? "setup-reply" : undefined}
      aria-hidden={props.typing ? "true" : undefined}
    >
      <BubbleContent class="message-copy">
        <Show when={props.typing}>
          <TypingDots class="setup-typing-dots" />
        </Show>
        <bdi>{props.text}</bdi>
      </BubbleContent>
    </Bubble>
  );
}

export function FirstRunChat(props: FirstRunChatProps) {
  const { t } = useText();
  const saved = untrack(() => props.draft);
  let continueAt = savedPlace(saved);
  const placeAfterPlan = (): SavedPlace => {
    const place = continueAt ?? { step: "work" };
    continueAt = undefined;
    return place.step === "topic" && !props.routinesAvailable ? { step: "phone" } : place;
  };
  const [state, setState] = createStore<ChatState>({
    ...untrack((): SavedPlace => (props.plan ? { step: "plan" } : placeAfterPlan())),
    goals: [...(saved?.goals ?? [])],
    task: saved?.task ?? "",
    picks: { ...saved?.picks },
    name: saved?.name || untrack(() => props.initialName),
    connectedPhone: saved?.connectedPhone ?? "",
    typing: false,
  });
  const interview = createMemo(() =>
    firstRunQuestions(
      t,
      { goals: state.goals, task: state.task },
      { email: props.emailAvailable, routines: props.routinesAvailable || state.step === "topic" },
    ),
  );
  const goals = createMemo(() => firstRunGoals(t));
  const workQuestion = createMemo(() =>
    firstRunQuestion("work", t("onboarding.chat.work.question"), goals(), { multiSelect: true }),
  );
  const pick = (step: PickStep) => pickLabel(interview()[step]?.[0]?.options ?? [], state.picks[step]);
  const weekly = () => interview().weekly?.suggestion(pick("topic"));
  const focuses = () => interview().focuses;
  const connected = () => state.step === "connect" && props.plan?.connected;
  const planChoice = () => interview().planChoice(pick("plan"));
  const historyProvider = createMemo((previous: AgentProviderId | null | undefined) => {
    if (props.plan && planChoice() === "free") return null;
    return connected() || state.step === "work" || previous === undefined ? (props.historyProvider ?? null) : previous;
  });
  const suggestions = createFirstRunSuggestions(
    historyProvider,
    focuses,
    () => state.step === "agents" && !state.typing && !props.hidden,
  );
  const [answerPending, setAnswerPending] = createSignal(false);
  const phone = createFirstRunPhone(() => props.mobileConnect, finishPhone);
  const skipDisabled = () => props.busy || answerPending();
  const phoneSetup = () => state.detail === "install" && interview().phonePlatform(pick("phone"));
  const questions = () => {
    const current = state.step;
    if (props.hidden || state.detail || current === "name" || current === "connect") return;
    if (current === "agents") return suggestions.questions();
    if (current === "work") return workQuestion();
    return interview()[current];
  };
  const initialPicks = (): Record<string, string[]> | undefined => {
    const step = state.step;
    if (step === "work") return { work: goalLabels(t, { goals: state.goals, task: "" }) };
    if (step === "agents") return { agents: suggestions.selected().map((item) => item.label) };
    if (step === "connect" || step === "name") return;
    const saved = state.picks[step];
    return saved && "index" in saved ? { [step]: [pick(step)] } : undefined;
  };
  const unfinished = new Map<string, string>();
  function rememberDraft(id: string | undefined, values: Record<string, string> | undefined) {
    if (!id) return;
    const value = values?.[id];
    if (value) unfinished.set(id, value);
    else unfinished.delete(id);
  }
  const drafts = () => {
    const step = state.step;
    if (step !== "plan" && step !== "work" && step !== "topic") return;
    const saved = step === "work" ? { text: state.task } : state.picks[step];
    const text = unfinished.get(step) ?? (saved && "text" in saved ? saved.text : undefined);
    return text ? { [step]: text } : undefined;
  };
  const submitLabel = () => {
    if (state.step === "agents") return props.error ? t("common.retry") : t("onboarding.action.open");
    if (state.step === "work") return t("common.continue");
  };
  const customPlaceholder = () => {
    if (state.step === "plan") return t("onboarding.chat.plans.other");
    if (state.step === "work") return t("onboarding.chat.work.other");
    if (state.step === "topic") return t("prompt.question.somethingElse");
    return undefined;
  };
  const name = () => state.name.trim();
  const firstStep = () => (props.plan ? "plan" : "work");
  const allSteps = createMemo(() => {
    const steps: SetupQuestion[] = setupQuestions.slice(setupQuestions.indexOf(firstStep()));
    if (interview().topic) steps.push("topic");
    steps.push("phone", "agents");
    return steps;
  });
  const step = () => allSteps().indexOf(state.step === "connect" ? "plan" : state.step);
  const adjacent = (direction: 1 | -1) => {
    const index = step() + direction;
    const question = allSteps()[index];
    return question === "phone" && state.connectedPhone ? allSteps()[index + direction] : question;
  };
  const nextStep = () => adjacent(1) ?? "agents";
  const freeLabel = () => interview().plan[0]?.options?.at(-1)?.label ?? "";
  const optionIcon = (label: string): JSX.Element => {
    if (state.step === "agents") return suggestions.icon(label);
    if (state.step === "plan") {
      const choice = interview().planChoice(label);
      if (choice === "codex" || choice === "claude" || choice === "antigravity")
        return <ProviderLogo provider={choice} />;
      return <Gift />;
    }
    if (state.step === "topic") return label === interview().weekly?.skip ? <Clock3 /> : <CalendarClock />;
    if (state.step === "phone") {
      const platform = interview().phonePlatform(label);
      return platform ? <PlatformLogo platform={platform} /> : <Clock3 />;
    }
    switch (goals().find((goal) => goal.label === label)?.id) {
      case "shop":
        return <Store />;
      case "customers":
        return <Mail />;
      case "social":
        return <UsersRound />;
      case "report":
        return <ChartNoAxesColumnIncreasing />;
      default:
        return <PencilLine />;
    }
  };
  const downloadShown = () => Boolean(props.plan?.downloading) && planChoice() === "free";
  const planReply = () => {
    if (planChoice() === "free") return t("onboarding.chat.free");
    if (state.step === "connect") {
      if (planChoice() === "other") return t("onboarding.chat.connectUnknown");
      return props.plan?.choosing || !props.plan?.provider
        ? t("onboarding.chat.connectOther")
        : t("onboarding.chat.connect", { provider: props.plan.provider });
    }
    return t("onboarding.chat.connected", { provider: props.plan?.provider ?? "" });
  };
  const reply = (previous: Exclude<SetupQuestion, "name" | "agents">): string => {
    switch (previous) {
      case "plan":
        return planReply();
      case "work":
        return t("onboarding.chat.work.reply");
      case "topic":
        return weekly() ? t("onboarding.chat.weekly.reply") : t("onboarding.chat.weekly.later");
      case "phone":
        if (state.connectedPhone) return t("settings.mobileConnect.qr.connected", { name: state.connectedPhone });
        return interview().phonePlatform(pick("phone"))
          ? t("onboarding.chat.phone.later")
          : t("onboarding.chat.phone.skipped");
    }
  };
  const previousStep = createMemo((): SetupQuestion | undefined => {
    if (state.step === "connect") return "plan";
    if (phoneSetup()) return "phone";
    return allSteps()[step() - 1];
  });
  const exchangeAt = (previous: SetupQuestion | undefined): Exchange | undefined => {
    if (!previous) return;
    if (previous === "name")
      return name()
        ? {
            question: t("onboarding.chat.name"),
            answer: name(),
            reply: t("onboarding.chat.greet", { name: name() }),
          }
        : undefined;
    if (previous === "work")
      return {
        question: t("onboarding.chat.work.question"),
        answer: goalLabels(t, state).join(" · ") || t("onboarding.chat.work.none"),
        reply: reply(previous),
      };
    if (previous === "agents") return;
    const question = interview()[previous]?.[0]?.question;
    if (!question) return;
    return { question, answer: pick(previous), reply: phoneSetup() ? undefined : reply(previous) };
  };
  const history = createMemo(() => exchangeAt(previousStep()), { equals: sameExchange });
  const fades = createScrollFades();
  onCleanup(fades.stop);
  let thread!: HTMLDivElement;

  createEffect(
    () => state.step,
    (current) => {
      untrack(() => props.onStep?.(current));
    },
  );

  createEffect(
    () => {
      const { typing: _typing, ...draft } = deep(state);
      return draft;
    },
    (draft) => {
      const place = draft.step === "plan" || draft.step === "connect" ? continueAt : undefined;
      untrack(() => props.onDraft?.(place ? { ...draft, ...place } : draft));
    },
  );

  function advance(draft: ChatState, step: FirstRunChatStep) {
    draft.detail = undefined;
    draft.step = step;
    draft.typing = !prefersReducedMotion();
  }

  function changeTurn(update: () => void) {
    const current = state.step;
    return firstRunTransition(
      "answer",
      () => {
        if (thread.isConnected && state.step === current && !props.hidden && !props.busy) update();
      },
      thread,
    );
  }

  createEffect(
    () => state.typing && state.step,
    (typing) => {
      if (!typing) return;
      const timer = window.setTimeout(() => {
        setState((draft) => {
          draft.typing = false;
        });
      }, TYPING_MS);
      return () => window.clearTimeout(timer);
    },
  );

  createEffect(connected, (ready) => {
    if (!ready) return;
    const place = untrack(() => placeAfterPlan());
    const provider = untrack(() => props.plan?.provider ?? "");
    const changed = untrack(() => interview().planChoice(provider) !== planChoice());
    const saved = untrack(() => selection("plan", provider));
    setState((draft) => {
      if (changed) draft.picks.plan = saved;
      advance(draft, place.step);
      draft.detail = place.detail;
    });
  });

  function positionThread(layout: { waiting: boolean; introducing: boolean }, follow: boolean) {
    const bottom = thread.scrollHeight - thread.clientHeight;
    if (bottom <= 1) return;
    if (layout.introducing) {
      thread.scrollTop = 0;
      return;
    }
    const behavior = follow && !prefersReducedMotion() ? "smooth" : "instant";
    if (layout.waiting) {
      thread.scrollTop = bottom;
      thread.querySelector(".setup-reply[aria-hidden]")?.scrollIntoView({ block: "nearest", behavior: "instant" });
      return;
    }
    const next = thread.querySelector(".setup-next");
    const padding = Number.parseFloat(getComputedStyle(thread).scrollPaddingTop);
    if (next && next.clientHeight + padding * 2 > thread.clientHeight) {
      next.scrollIntoView({ block: "start", behavior });
    } else if (bottom - thread.scrollTop > 1) {
      thread.scrollTo({ top: bottom, behavior });
    }
  }

  createEffect(
    () => ({
      step: state.step,
      waiting: state.typing,
      introducing: state.step === firstStep() && !state.typing && !state.detail && !props.error,
      detail: state.detail,
      phone: phoneSetup(),
      signingIn: phone.signingIn(),
      inactive: props.hidden || props.busy,
      error: props.error,
    }),
    (current, previous) => {
      if (current.inactive) return;
      positionThread(current, previous?.step === current.step && previous.waiting);
      fades.measure();
      if (current.waiting) return;
      const samePlace =
        previous !== undefined &&
        !previous.waiting &&
        !previous.inactive &&
        previous.step === current.step &&
        previous.detail === current.detail &&
        previous.phone === current.phone &&
        previous.signingIn === current.signingIn;
      const frame = requestAnimationFrame(() => {
        if (samePlace && document.activeElement !== document.body) return;
        const field = thread.querySelector<HTMLInputElement>("#first-name");
        const question = thread.querySelector<HTMLElement>('.question-prompt-page[data-pos="current"]');
        if (question) question.tabIndex = -1;
        const target =
          field ??
          question ??
          thread.querySelector<HTMLElement>(".setup-phone-title, .setup-provider, .setup-connect-card");
        if (target && !target.contains(document.activeElement)) target.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frame);
    },
  );

  function back() {
    if (props.busy) return;
    props.onClearError?.();
    if (state.step === firstStep()) return props.onBack();
    if (phoneSetup() && phone.signingIn()) return phone.close();
    const previous = state.detail ? state.step : state.step === "connect" ? "plan" : adjacent(-1);
    if (!previous) return;
    setState((draft) => {
      draft.step = previous;
      draft.detail = undefined;
      draft.typing = false;
    });
  }

  function choosePlan(value: string, continued = false) {
    const plan = props.plan;
    if (!plan || props.busy) return;
    const choice = interview().planChoice(value);
    const saved = selection("plan", value);
    const place: SavedPlace = choice === "free" ? placeAfterPlan() : { step: "connect" };
    props.onClearError?.();
    setState((draft) => {
      draft.picks.plan = saved;
      advance(draft, place.step);
      draft.detail = place.detail;
    });
    plan.onChoose(choice, continued);
  }

  onSettled(() => {
    if (!props.plan || !continueAt) return;
    const chosen = pick("plan");
    if (chosen) choosePlan(chosen, true);
  });

  function selection(step: PickStep, value: string): FirstRunPick {
    const index = interview()[step]?.[0]?.options?.findIndex((option) => option.label === value) ?? -1;
    return index < 0 ? { text: value } : { index };
  }

  function chooseMultiple(id: string, values: readonly string[]) {
    if (id === "agents") return suggestions.choose(values);
    if (id === "work") return changeGoals(values, state.task);
  }

  function changeGoals(labels: readonly string[], task: string) {
    const chosen = goals()
      .filter(({ label }) => labels.includes(label))
      .map(({ id }) => id);
    if (task === state.task && chosen.join() === state.goals.join()) return;
    unfinished.delete("topic");
    setState((draft) => {
      draft.goals = chosen;
      draft.task = task;
      delete draft.picks.topic;
    });
  }

  function answer(values: readonly string[]) {
    const value = values[0] ?? "";
    const current = state.step;
    if (current === "plan") return choosePlan(value);
    if (current === "connect" || current === "name") return;
    props.onClearError?.();
    if (current === "work") {
      const typed = values.find((label) => !goals().some((goal) => goal.label === label)) ?? "";
      changeGoals(values, typed);
    }
    if (current === "agents") return finish();
    const next = nextStep();
    if (current === "work") {
      setState((draft) => {
        advance(draft, next);
      });
      return;
    }
    const showPhone = current === "phone" && interview().phonePlatform(value);
    const saved = selection(current, value);
    setState((draft) => {
      draft.picks[current] = saved;
      if (showPhone) draft.detail = "install";
      else advance(draft, next);
    });
  }

  function finishPhone(deviceName = "") {
    const next = untrack(nextStep);
    setState((draft) => {
      draft.connectedPhone = deviceName;
      advance(draft, next);
    });
  }

  function finish() {
    if (props.plan && !props.plan.connected && planChoice() !== "free") {
      continueAt = { step: "agents" };
      setState((draft) => {
        advance(draft, "connect");
      });
      return;
    }
    const picked = weekly();
    props.onFinish({
      name: name(),
      goals: [...state.goals],
      task: state.task,
      specialists: suggestions.selected().map((item) => item.specialist),
      pages: firstRunPages(focuses(), Boolean(picked), props.crmAvailable),
      weekly: picked,
      phone: state.connectedPhone ? undefined : interview().phonePlatform(pick("phone")),
    });
  }

  return (
    <main
      class="onboarding-screen first-run-screen setup-meet"
      data-step={state.step}
      aria-label={t("onboarding.chat.title")}
      inert={props.busy}
      hidden={props.hidden}
    >
      <div class="setup-scene" aria-hidden="true">
        <FirstRunScene
          step={state.step}
          name={name()}
          focus={focuses()[0]}
          crew={suggestions.crew()}
          joined={suggestions.joined}
        />
      </div>
      <section class="setup-chat">
        <header class="setup-bar">
          <Button
            class="setup-back"
            size="sm"
            variant="ghost"
            disabled={props.busy}
            onClick={() => {
              if (state.step === firstStep() || phoneSetup()) back();
              else void changeTurn(back);
            }}
          >
            <ArrowLeft />
            {t("common.back")}
          </Button>
          <FirstRunProgress position={step() + 1} total={allSteps().length} />
          <Show when={state.step !== "agents" && !phoneSetup()}>
            <Button
              class="setup-skip"
              size="sm"
              variant="ghost"
              disabled={skipDisabled()}
              onClick={() => props.onFinish()}
            >
              {t("onboarding.chat.skip")}
              <ArrowRight />
            </Button>
          </Show>
        </header>
        <div
          class={["setup-thread", fades.classes()]}
          ref={(element) => {
            thread = element;
            fades.bind(element);
          }}
          onScroll={fades.measure}
        >
          <div class="setup-content" ref={fades.watch} data-typing={state.typing ? "" : undefined}>
            <Show when={state.step === firstStep()}>
              <div class="setup-intro">
                <h1>{t("onboarding.chat.title")}</h1>
              </div>
            </Show>
            <Show when={history()} keyed>
              {(exchange) => (
                <BubbleGroup class="setup-history" role="log" aria-label={GUIDE_NAME}>
                  <SetupReply text={exchange.question} />
                  <SetupReply text={exchange.answer} user />
                  <Show when={exchange.reply}>{(text) => <SetupReply text={text()} typing={state.typing} />}</Show>
                </BubbleGroup>
              )}
            </Show>
            <div class="setup-next" inert={state.typing} aria-hidden={state.typing ? "true" : undefined}>
              <Show when={state.step === "name"}>
                <form
                  class="setup-greeting"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (props.busy) return;
                    void changeTurn(() => {
                      props.onClearError?.();
                      setState((draft) => {
                        draft.name = draft.name.trim();
                        advance(draft, nextStep());
                        if (!draft.name) draft.typing = false;
                      });
                    });
                  }}
                >
                  <label class="question-prompt-title" for="first-name">
                    {t("onboarding.chat.name")}
                  </label>
                  <Input
                    id="first-name"
                    autocomplete="given-name"
                    placeholder={t("onboarding.chat.placeholder")}
                    dir="auto"
                    maxlength={INPUT_LIMITS.agentName}
                    value={state.name}
                    onValueChange={(value) =>
                      setState((draft) => {
                        draft.name = value;
                      })
                    }
                  />
                  <div class="setup-actions">
                    <Button type="submit">
                      {t("common.continue")} <ArrowRight />
                    </Button>
                  </div>
                </form>
              </Show>
              <Show when={state.step === "connect" && props.plan}>
                {(plan) => (
                  <>
                    {plan().card()}
                    <div class="setup-actions">
                      {plan().actions?.()}
                      <Button
                        variant="ghost"
                        disabled={props.busy}
                        onClick={() => void changeTurn(() => choosePlan(freeLabel()))}
                      >
                        {t("onboarding.choice.startFreeInstead")}
                      </Button>
                    </div>
                  </>
                )}
              </Show>
              <Show keyed when={questions()}>
                {(current) => (
                  <QuestionPromptBubble
                    questions={current}
                    initialPicks={initialPicks()}
                    drafts={drafts()}
                    onDraftsChange={(values) => rememberDraft(current[0]?.id, values)}
                    onMultiSelectChange={chooseMultiple}
                    onAnswerPendingChange={setAnswerPending}
                    allowEmptySelection
                    submitLabel={submitLabel()}
                    submitIcon={() => <ArrowRight />}
                    answerLimit={INPUT_LIMITS.agentDescription}
                    allowCustomAnswer={customPlaceholder() !== undefined}
                    customPlaceholder={customPlaceholder()}
                    optionIcon={optionIcon}
                    optionHint={suggestions.hint}
                    customIcon={() => <Pencil />}
                    onOpenLink={(url) => void onboardingPort().openUrl(url)}
                    onSubmit={async (answers) => {
                      if (!Object.keys(answers).length) return false;
                      const values = Object.values(answers)[0] ?? [];
                      if (state.step === "agents") {
                        if (!props.busy) answer(values);
                        return false;
                      }
                      await changeTurn(() => answer(values));
                      return true;
                    }}
                  />
                )}
              </Show>
              <Show when={state.step === "agents" && suggestions.failed()}>
                <div class="setup-actions">
                  <Button variant="outline" onClick={() => void suggestions.retry()}>
                    {t("common.retry")}
                  </Button>
                </div>
              </Show>
              <Show when={phoneSetup()} keyed>
                {(platform) => <FirstRunPhone platform={platform} phone={phone} onLater={() => finishPhone()} />}
              </Show>
            </div>
            <Show when={props.error}>
              <p class="onboarding-error" role="alert">
                {props.error} <ErrorReference reference={props.reference} />
              </p>
            </Show>
            <Show when={props.busy && props.saveStatus}>
              {(status) => (
                <p class="setup-saving" role="status">
                  <Spinner size="sm" /> {status()}
                </p>
              )}
            </Show>
          </div>
        </div>
        <Show when={state.step === "plan" && props.plan}>
          {(plan) => <footer class="setup-footer">{plan().consent()}</footer>}
        </Show>
        <Show when={downloadShown()}>
          <footer class="setup-footer">
            <SetupDownload progress={props.plan?.progress ?? null} />
          </footer>
        </Show>
      </section>
    </main>
  );
}
