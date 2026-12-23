import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AppTranslate } from "@openbot/i18n";
import type { FirstRunAnswers, OnboardingFocus } from "./first-run-profile";

const DEFAULT_FOCUSES = ["sales", "social", "email"] as const satisfies readonly OnboardingFocus[];
const TOPIC_COUNT = 3;

export function focusTasks(t: AppTranslate, focus: OnboardingFocus) {
  switch (focus) {
    case "shop":
      return {
        topics: [t("onboarding.chat.shop.stock"), t("onboarding.chat.shop.orders"), t("onboarding.chat.shop.slow")],
        instruction: (topic: string) => t("onboarding.chat.shop.instruction", { topic }),
      };
    case "social":
      return {
        topics: [
          t("onboarding.chat.social.posts"),
          t("onboarding.chat.social.leads"),
          t("onboarding.chat.social.rivals"),
        ],
        instruction: (topic: string) => t("onboarding.chat.social.instruction", { topic }),
      };
    case "sales":
      return {
        topics: [
          t("onboarding.chat.sales.compare"),
          t("onboarding.chat.sales.invoices"),
          t("onboarding.chat.sales.best"),
        ],
        instruction: (topic: string) => t("onboarding.chat.sales.instruction", { topic }),
      };
    case "daily":
      return {
        topics: [t("onboarding.chat.daily.week"), t("onboarding.chat.daily.meals"), t("onboarding.chat.daily.weekend")],
        instruction: (topic: string) => t("onboarding.chat.daily.instruction", { topic }),
      };
    case "research":
      return {
        topics: [
          t("onboarding.chat.research.deals"),
          t("onboarding.chat.research.products"),
          t("onboarding.chat.research.news"),
        ],
        instruction: (topic: string) => t("onboarding.chat.research.instruction", { topic }),
      };
    case "email":
      return {
        topics: [
          t("onboarding.chat.email.replies"),
          t("onboarding.chat.email.unread"),
          t("onboarding.chat.email.deadlines"),
        ],
        instruction: (topic: string) => t("onboarding.chat.email.instruction", { topic }),
      };
    case "writing":
      return {
        topics: [
          t("onboarding.chat.writing.post"),
          t("onboarding.chat.writing.summary"),
          t("onboarding.chat.writing.family"),
        ],
        instruction: (topic: string) => t("onboarding.chat.writing.instruction", { topic }),
      };
    case "coding":
      return {
        topics: [
          t("onboarding.chat.coding.changes"),
          t("onboarding.chat.coding.reviews"),
          t("onboarding.chat.coding.bugs"),
        ],
        instruction: (topic: string) => t("onboarding.chat.coding.instruction", { topic }),
      };
  }
}

function weeklyName(text: string) {
  const line = text.replace(/\s+/gu, " ").trim();
  if (line.length <= INPUT_LIMITS.routineName) return line;
  const start = line.slice(0, INPUT_LIMITS.routineName - 1).replace(/\p{Surrogate}$/u, "");
  const space = start.lastIndexOf(" ");
  return `${space > 0 ? start.slice(0, space) : start}…`;
}

export function weeklyFollowUp(t: AppTranslate, focuses: readonly OnboardingFocus[], emailAvailable: boolean) {
  const usable = (focus: OnboardingFocus) => focus !== "email" || emailAvailable;
  const chosen = focuses.filter(usable);
  const areas = (chosen.length ? chosen : DEFAULT_FOCUSES.filter(usable)).map((focus) => ({
    focus,
    ...focusTasks(t, focus),
  }));
  const topics = Array.from({ length: TOPIC_COUNT }, (_, index) =>
    areas.flatMap(({ focus, topics, instruction }) => {
      const label = topics[index];
      return label ? [{ label, focus, instruction }] : [];
    }),
  )
    .flat()
    .slice(0, TOPIC_COUNT);
  const skip = t("onboarding.chat.weekly.skip");
  return {
    skip,
    options: [...topics.map(({ label }) => ({ label })), { label: skip }],
    suggestion: (label: string): FirstRunAnswers["weekly"] => {
      if (!label || label === skip) return;
      const topic = topics.find((item) => item.label === label);
      return {
        name: weeklyName(label),
        instruction: topic?.instruction(label) ?? label,
        focus: topic?.focus,
      };
    },
  };
}
