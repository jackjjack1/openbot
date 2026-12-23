import { AGENT_PROVIDERS, agentProviderDescriptor } from "@openbot/contracts/agent-providers";
import type { AgentPromptQuestion, AgentProviderId } from "@openbot/contracts/ipc";
import type { AppTranslate } from "@openbot/i18n";
import type { FirstRunSpecialist } from "./first-run-specialists";
import { typedGoalFocus } from "./first-run-typed-goal";
import { weeklyFollowUp } from "./first-run-weekly";

export const setupQuestions = ["plan", "work", "name"] as const;
export type FirstRunPlan = AgentProviderId | "other" | "free";
const PLAN_PROVIDERS = ["codex", "claude", "antigravity"] as const satisfies readonly AgentProviderId[];
const TYPED_PROVIDERS = AGENT_PROVIDERS.filter((provider) => provider !== "opencode" && provider !== "acp");
const TYPED_NAMES: Partial<Record<AgentProviderId, readonly string[]>> = {
  codex: ["codex", "chat gpt", "gpt", "openai", "open ai"],
  claude: ["anthropic"],
  antigravity: ["antigravity", "google"],
  grok: ["xai"],
  copilot: [],
};
export const ONBOARDING_FOCUSES = [
  "shop",
  "email",
  "social",
  "sales",
  "daily",
  "research",
  "writing",
  "coding",
] as const;
export type OnboardingFocus = (typeof ONBOARDING_FOCUSES)[number];
export const GOAL_IDS = ["shop", "customers", "social", "report"] as const;
export type GoalId = (typeof GOAL_IDS)[number];
export type FirstRunPage = "schedule" | "crm" | "library";
export type PhonePlatform = "ios" | "android";
export type SetupQuestion = (typeof setupQuestions)[number] | "topic" | "phone" | "agents";
export type FirstRunChatStep = SetupQuestion | "connect";
export type FirstRunPick = { index: number } | { text: string };

export type PickStep = Exclude<SetupQuestion, "work" | "name" | "agents">;

export interface FirstRunDraft {
  step: FirstRunChatStep;
  detail?: "install" | undefined;
  goals: GoalId[];
  task: string;
  picks: Partial<Record<PickStep, FirstRunPick | undefined>>;
  name: string;
  connectedPhone: string;
}

export function isSetupStarted(draft: FirstRunDraft | undefined): draft is FirstRunDraft {
  return draft !== undefined && draft.step !== "plan" && draft.step !== "connect";
}

export function pickLabel(options: readonly { label: string }[], pick: FirstRunPick | undefined): string {
  if (!pick) return "";
  return "text" in pick ? pick.text : (options[pick.index]?.label ?? "");
}

export interface FirstRunAnswers {
  name: string;
  goals: GoalId[];
  task: string;
  specialists: FirstRunSpecialist[];
  pages: FirstRunPage[];
  phone?: PhonePlatform | undefined;
  weekly?: { name: string; instruction: string; focus?: OnboardingFocus | undefined } | undefined;
}

const goalFocus = {
  shop: "shop",
  customers: "email",
  social: "social",
  report: "sales",
} as const satisfies Record<GoalId, OnboardingFocus>;

export function goalFocuses(goals: readonly GoalId[], task: string): OnboardingFocus[] {
  const typed = typedGoalFocus(task);
  return Array.from(new Set([...goals.map((goal) => goalFocus[goal]), ...(typed ? [typed] : [])]));
}

export function firstRunPages(focuses: readonly OnboardingFocus[], weekly: boolean, crm: boolean): FirstRunPage[] {
  const has = (...wanted: OnboardingFocus[]) => wanted.some((focus) => focuses.includes(focus));
  return [
    ...(weekly ? (["schedule"] as const) : []),
    ...(crm && has("email", "social") ? (["crm"] as const) : []),
    ...(has("sales", "writing") ? (["library"] as const) : []),
  ];
}

export function firstRunGoals(t: AppTranslate) {
  const texts = {
    shop: {
      label: t("onboarding.chat.goals.shop.label"),
      detail: t("onboarding.chat.goals.shop.detail"),
      first: t("onboarding.chat.goals.shop.first"),
      starter: t("onboarding.chat.goals.shop.starter"),
    },
    customers: {
      label: t("onboarding.chat.goals.customers.label"),
      detail: t("onboarding.chat.goals.customers.detail"),
      first: t("onboarding.chat.goals.customers.first"),
      starter: t("onboarding.chat.goals.customers.starter"),
    },
    social: {
      label: t("onboarding.chat.goals.social.label"),
      detail: t("onboarding.chat.goals.social.detail"),
      first: t("onboarding.chat.goals.social.first"),
      starter: t("onboarding.chat.goals.social.starter"),
    },
    report: {
      label: t("onboarding.chat.goals.report.label"),
      detail: t("onboarding.chat.goals.report.detail"),
      first: t("onboarding.chat.goals.report.first"),
      starter: t("onboarding.chat.goals.report.starter"),
    },
  } as const satisfies Record<GoalId, { label: string; detail: string; first: string; starter: string }>;
  return GOAL_IDS.map((id) => ({ id, focus: goalFocus[id], ...texts[id] }));
}

export function goalLabels(t: AppTranslate, { goals, task }: { goals: readonly GoalId[]; task: string }): string[] {
  const labels = firstRunGoals(t)
    .filter(({ id }) => goals.includes(id))
    .map(({ label }) => label);
  return task ? [...labels, task] : labels;
}

export function firstRunQuestion(
  id: string,
  text: string,
  options: readonly { label: string; description?: string }[],
  settings: Pick<AgentPromptQuestion, "multiSelect" | "detail"> = {},
): AgentPromptQuestion[] {
  return [
    {
      id,
      header: text,
      question: text,
      isSecret: false,
      ...settings,
      options: options.map(({ label, description }) => ({ label, description: description ?? "" })),
    },
  ];
}

function wholeWord(text: string): RegExp {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu");
}

function typedProvider(answer: string): AgentProviderId | undefined {
  return TYPED_PROVIDERS.find((provider) =>
    [agentProviderDescriptor(provider).displayName, ...(TYPED_NAMES[provider] ?? [provider])].some((name) =>
      wholeWord(name).test(answer),
    ),
  );
}

function firstRunPlans(t: AppTranslate) {
  return [
    ...PLAN_PROVIDERS.map((plan) => ({ plan, label: agentProviderDescriptor(plan).displayName })),
    { plan: "free", label: t("onboarding.chat.plans.free") },
  ] as const satisfies readonly { plan: FirstRunPlan; label: string }[];
}

export function firstRunQuestions(
  t: AppTranslate,
  work: { goals: readonly GoalId[]; task: string },
  available: { email: boolean; routines: boolean },
) {
  const plans = firstRunPlans(t);
  const focuses = goalFocuses(work.goals, work.task);
  const weekly = available.routines ? weeklyFollowUp(t, focuses, available.email) : undefined;
  const phones = [
    { platform: "ios", label: t("sidebar.mobileApp.iphone") },
    { platform: "android", label: t("sidebar.mobileApp.android") },
    { platform: undefined, label: t("onboarding.chat.phone.no") },
  ] as const satisfies readonly { platform: PhonePlatform | undefined; label: string }[];
  return {
    plan: firstRunQuestion("plan", t("onboarding.chat.plan"), plans, { detail: t("onboarding.history.privacy") }),
    planChoice: (answer: string): FirstRunPlan =>
      plans.find((item) => item.label === answer)?.plan ?? typedProvider(answer) ?? "other",
    weekly,
    topic: weekly ? firstRunQuestion("topic", t("onboarding.chat.weekly.question"), weekly.options) : undefined,
    phone: firstRunQuestion("phone", t("onboarding.chat.phone.question"), phones),
    phonePlatform: (answer: string) => phones.find((item) => item.label === answer)?.platform,
    focuses,
  };
}
