import { MAIN_THREAD_ID } from "@openbot/ui/features/conversation/threads/thread-types";
import { useText } from "@openbot/ui/text";
import { createMemo, createSignal, Loading, onSettled, Show } from "solid-js";
import { serverHasEmail } from "../email/email-access";
import { type FirstRunAnswers, firstRunGoals, firstRunQuestion, goalFocuses } from "../onboarding/first-run-profile";
import { type FirstChat, useSetup } from "../onboarding/onboarding-context";
import { serverRoleCanAdminister } from "../servers/server-capabilities";
import { useSettings } from "../settings/settings-context";
import { useUsage } from "../usage/usage-context";
import { useWindowPage } from "../window/window-page-context";
import { QuestionPromptBubble } from "./conversation-cards";
import { useConversationViewScope } from "./conversation-scope";

const GREETING_WAIT_MS = 8_000;
const MAX_ACTIONS = 4;
const MIN_ACTIONS = 3;

type StartedChat = Extract<FirstChat, { action: "start" }>;

type FirstChatChoice = { label: string; description?: string } & (
  | { send: string }
  | { run: (source: HTMLElement | null) => void }
);

function sameChat(current: FirstChat | undefined, target: FirstChat): boolean {
  return (
    current?.action === target.action &&
    current.serverId === target.serverId &&
    current.accountId === target.accountId &&
    current.agentId === target.agentId
  );
}

export function FirstChatPrompt(props: { target: FirstChat }) {
  const { t } = useText();
  const setup = useSetup();
  const settings = useSettings();
  const usage = useUsage();
  const pages = useWindowPage();
  const view = useConversationViewScope();
  const reviewOnly = () => props.target.reviewOnly === true;
  const [greetingLate, setGreetingLate] = createSignal(false);
  onSettled(() => {
    const timer = setTimeout(() => setGreetingLate(true), GREETING_WAIT_MS);
    return () => clearTimeout(timer);
  });
  const greeted = () =>
    greetingLate() || (view.props.queue?.agentId === props.target.agentId && !view.props.queue.welcome);
  const visible = () =>
    greeted() &&
    (!reviewOnly() || (!view.props.activeTurnId && choices().length > 0)) &&
    !view.composerHasContent() &&
    !view.currentDraft().replyToMessageId &&
    !view.editingDeliveryId() &&
    !view.submitting() &&
    !view.pendingSendWaits() &&
    !view.attachmentBusy() &&
    view.voicePhase() === "idle" &&
    !view.voiceConversationOpen();

  function taskChoices(answers: Pick<FirstRunAnswers, "goals" | "task"> | undefined): FirstChatChoice[] {
    const task = answers?.task;
    const chosen = firstRunGoals(t).filter(({ id }) => answers?.goals.includes(id));
    return [
      ...(task ? [{ label: task, send: t("onboarding.chat.own.starter", { task }) }] : []),
      ...chosen.map(({ first, starter }) => ({ label: first, send: starter })),
    ];
  }

  function suggestedTasks(): FirstChatChoice[] {
    return taskChoices({ goals: ["customers", "social"], task: "" });
  }

  function tour(): FirstChatChoice {
    const label = t("onboarding.chat.tour");
    return { label, send: label };
  }

  function chooseNotifications(target: StartedChat, allowed: boolean) {
    settings.updateGeneralSettings({ ...settings.generalSettings(), desktopNotifications: allowed });
    if (allowed) void Promise.resolve(settings.sendTestNotification()).catch(() => undefined);
    closeNotifications(target);
  }

  function closeNotifications(target: StartedChat) {
    setup.setFirstChat(target.answers.weekly ? { ...target, askNotify: false } : undefined);
  }

  const choices = createMemo((): FirstChatChoice[] => {
    const target = props.target;
    if (target.action !== "start") {
      const resume: FirstChatChoice = {
        label: t("onboarding.chat.resume"),
        run: () => setup.setFirstChat({ ...target, action: "resuming" }),
      };
      if (target.reviewOnly) return [resume];
      const tasks = taskChoices(target.draft);
      return [...(tasks.length ? tasks : suggestedTasks()).slice(0, MAX_ACTIONS - 2), tour(), resume];
    }
    if (target.askNotify)
      return [
        { label: t("onboarding.chat.notify.yes"), run: () => chooseNotifications(target, true) },
        { label: t("onboarding.chat.notify.no"), run: () => chooseNotifications(target, false) },
      ];

    const { task, goals, phone } = target.answers;
    const canSchedule =
      serverRoleCanAdminister(view.props.server) && (!view.props.runtime || view.props.runtime.routines);
    const weekly = canSchedule ? target.answers.weekly : undefined;
    const review: FirstChatChoice[] = weekly
      ? [
          {
            label: t("onboarding.chat.weekly.review", { name: weekly.name }),
            run: () =>
              view.openRoutineSettings({
                name: weekly.name,
                instruction: weekly.instruction,
                schedule: { kind: "weekly", weekday: 1, time: "09:00" },
                onCreated: () => {
                  const latest = setup.firstChat();
                  if (latest?.action !== "start" || !sameChat(latest, target)) return;
                  setup.setFirstChat(
                    latest.reviewOnly && !latest.askNotify
                      ? undefined
                      : { ...latest, answers: { ...latest.answers, weekly: undefined } },
                  );
                },
              }),
          },
        ]
      : [];
    if (target.reviewOnly) return review;
    const more: FirstChatChoice[] = [];
    const once: FirstChatChoice[] =
      weekly && weekly.focus !== "email" && weekly.instruction !== task
        ? [{ label: t("onboarding.chat.weekly.once"), send: weekly.instruction }]
        : [];
    const inbox: FirstChatChoice[] =
      goalFocuses(goals, task).includes("email") && serverHasEmail(view.props.server) && usage.emailEnabled()
        ? [
            {
              label: t("agent.dock.openPage", { title: t("app.rail.email") }),
              description: t("onboarding.chat.email.connect"),
              run: pages.openEmail,
            },
          ]
        : [];
    for (const id of target.specialistIds) {
      const specialist = view.props.agents.find((agent) => agent.id === id);
      if (!specialist) continue;
      const profile = target.answers.specialists.find((item) => item.name === specialist.name);
      more.push({
        label: t("agent.dock.chatWith", { name: specialist.name }),
        ...(profile ? { description: profile.intro } : {}),
        run: () => view.props.onSelectAgent(specialist.id, MAIN_THREAD_ID),
      });
    }
    const tasks = taskChoices(target.answers);
    if (!tasks.length) more.unshift(...suggestedTasks());
    const inboxFirst = weekly?.focus === "email" && tasks.length + inbox.length + review.length <= MAX_ACTIONS;
    const actions = [
      ...tasks.slice(0, MAX_ACTIONS - review.length),
      ...(inboxFirst ? [...inbox, ...review] : [...review, ...inbox, ...once]),
    ];
    actions.push(...more);
    actions.splice(MAX_ACTIONS);
    if (actions.length < MIN_ACTIONS) actions.push(tour());
    if (phone) {
      const platform = phone === "ios" ? t("sidebar.mobileApp.iphone") : t("sidebar.mobileApp.android");
      actions.push({
        label: t("onboarding.chat.phone.install", { platform }),
        run: (source) => settings.openMobileInstall(phone, source),
      });
    }
    return actions.filter(({ label }, index) => actions.findIndex((choice) => choice.label === label) === index);
  });

  const questions = createMemo(() => {
    return firstRunQuestion("first", title(), choices());
  });

  function title() {
    if (props.target.action === "start" && props.target.askNotify) return t("onboarding.chat.notify.question");
    if (reviewOnly())
      return props.target.action === "start" ? t("onboarding.chat.weekly.pending") : t("onboarding.chat.unfinished");
    const name = props.target.action === "start" ? props.target.answers.name : props.target.draft?.name.trim();
    return name ? t("onboarding.chat.nextNamed", { name }) : t("onboarding.chat.first");
  }

  async function answer(answers: Record<string, string[]>) {
    if (!visible()) return false;
    const label = answers.first?.[0];
    if (label) {
      const choice = choices().find((item) => item.label === label);
      if (!choice) return false;
      if ("run" in choice) {
        const source = document.activeElement;
        choice.run(source instanceof HTMLElement ? source : null);
        return true;
      }
      return view.sendCardMessage(choice.send);
    }
    const target = props.target;
    if (target.action === "start" && target.askNotify) closeNotifications(target);
    else setup.setFirstChat(undefined);
    view.setComposerFocusRequest((request) => request + 1);
    return true;
  }

  return (
    <Show when={visible()}>
      <Loading>
        <div class="first-chat-prompt">
          <QuestionPromptBubble
            questions={questions()}
            allowCustomAnswer={false}
            elementRef={view.setRequiredInteractionElement}
            plainText
            resetOnSubmit
            onSubmit={answer}
            onOpenLink={(url) => void view.openExternalMessageUrl(url)}
          />
        </div>
      </Loading>
    </Show>
  );
}
