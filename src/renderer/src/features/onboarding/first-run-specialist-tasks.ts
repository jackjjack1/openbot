import type { AppTextKey, AppTranslate } from "@openbot/i18n";
import type { OnboardingFocus } from "./first-run-profile";
import type { SpecialistRole } from "./first-run-specialists";
import { focusTasks } from "./first-run-weekly";

export interface FirstTask {
  label: string;
  send: string;
}

const work = {
  shop: "shop",
  sales: "sales",
  data: "sales",
  marketing: "social",
  inbox: "email",
  plan: ["onboarding.chat.daily.week", "onboarding.chat.automate.steps", "onboarding.chat.email.deadlines"],
  research: ["onboarding.chat.social.rivals", "onboarding.chat.research.deals", "onboarding.chat.research.products"],
  write: ["onboarding.chat.goals.customers.first", "onboarding.chat.social.posts", "onboarding.chat.writing.summary"],
  debug: "coding",
  review: "coding",
  test: "coding",
  ship: "coding",
  build: ["onboarding.chat.build.tool", "onboarding.chat.build.feature", "onboarding.chat.build.explain"],
  design: ["onboarding.chat.design.website", "onboarding.chat.design.product", "onboarding.chat.design.brand"],
  automate: ["onboarding.chat.automate.find", "onboarding.chat.automate.steps", "onboarding.chat.automate.weekly"],
  language: ["onboarding.chat.language.page", "onboarding.chat.language.email", "onboarding.chat.language.check"],
} as const satisfies Record<SpecialistRole, OnboardingFocus | readonly AppTextKey[]>;

export function specialistTasks(t: AppTranslate, role: SpecialistRole): FirstTask[] {
  const tasks = work[role];
  if (typeof tasks !== "string")
    return tasks.map((key) => {
      const task = t(key);
      return { label: task, send: t("onboarding.chat.own.starter", { task }) };
    });
  const { topics, instruction } = focusTasks(t, tasks);
  return topics.map((label) => ({ label, send: instruction(label) }));
}
