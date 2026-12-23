import { AVATAR_HUES, SETUP_HISTORY_PROVIDERS } from "@openbot/contracts/ipc";
import { isOneOf } from "@openbot/contracts/runtime-values";
import { z } from "zod";
import { type FirstRunDraft, GOAL_IDS, ONBOARDING_FOCUSES } from "./first-run-profile";
import type { FirstChat } from "./onboarding-context";

const FIRST_CHAT_STORAGE_KEY = "openbot:first-chat";
const SETUP_DRAFT_STORAGE_KEY = "openbot:setup-draft";

const pickSchema = z.union([z.object({ index: z.number().int().nonnegative() }), z.object({ text: z.string() })]);
const pageSchema = z.enum(["schedule", "crm", "library"]);
const goalsSchema = z.array(z.enum(GOAL_IDS));
const phoneSchema = z.enum(["ios", "android"]);

const draftSchema: z.ZodType<FirstRunDraft> = z.object({
  step: z.enum(["plan", "connect", "work", "name", "topic", "phone", "agents"]),
  detail: z.literal("install").optional(),
  goals: goalsSchema,
  task: z.string(),
  picks: z.object({
    plan: pickSchema.optional(),
    topic: pickSchema.optional(),
    phone: pickSchema.optional(),
  }),
  name: z.string(),
  connectedPhone: z.string(),
});

const targetShape = {
  accountId: z.string(),
  serverId: z.string(),
  agentId: z.string(),
  threadId: z.string().nullable(),
};

const firstChatSchema: z.ZodType<FirstChat> = z.discriminatedUnion("action", [
  z.object({
    ...targetShape,
    action: z.literal("resume"),
    historyProvider: z.enum(SETUP_HISTORY_PROVIDERS).nullable(),
    draft: draftSchema.optional().catch(undefined),
    reviewOnly: z.boolean().optional(),
  }),
  z.object({
    ...targetShape,
    action: z.literal("start"),
    answers: z.object({
      name: z.string(),
      goals: goalsSchema,
      task: z.string(),
      specialists: z.array(
        z.object({
          name: z.string(),
          avatarHue: z.literal(AVATAR_HUES),
          avatarSeed: z.string(),
          description: z.string(),
          intro: z.string(),
          instruction: z.string().optional(),
        }),
      ),
      pages: z.array(pageSchema),
      phone: phoneSchema.optional(),
      weekly: z
        .object({ name: z.string(), instruction: z.string(), focus: z.enum(ONBOARDING_FOCUSES).optional() })
        .optional(),
    }),
    specialistIds: z.array(z.string()),
    reviewOnly: z.boolean().optional(),
    askNotify: z.boolean().optional(),
    after: z.string().optional(),
  }),
]);

const setupDraftSchema = z.object({ accountId: z.string(), serverId: z.string(), draft: draftSchema });

function read<T>(key: string, schema: z.ZodType<T>): T | undefined {
  try {
    const saved = window.localStorage.getItem(key);
    return saved ? schema.safeParse(JSON.parse(saved)).data : undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === undefined) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function readFirstChat(): FirstChat | undefined {
  return read(FIRST_CHAT_STORAGE_KEY, firstChatSchema);
}

export function saveFirstChat(target: FirstChat | undefined): void {
  if (target?.action !== "resuming" && target?.action !== "resume") {
    write(FIRST_CHAT_STORAGE_KEY, target);
    return;
  }
  const historyProvider = isOneOf(SETUP_HISTORY_PROVIDERS, target.historyProvider) ? target.historyProvider : null;
  write(FIRST_CHAT_STORAGE_KEY, { ...target, action: "resume", historyProvider });
}

export function readSetupDraft(accountId: string, serverId: string): FirstRunDraft | undefined {
  const saved = read(SETUP_DRAFT_STORAGE_KEY, setupDraftSchema);
  return saved?.accountId === accountId && saved.serverId === serverId ? saved.draft : undefined;
}

export function saveSetupDraft(accountId: string, serverId: string, draft: FirstRunDraft): void {
  write(SETUP_DRAFT_STORAGE_KEY, { accountId, serverId, draft });
}

export function clearSetupDraft(): void {
  write(SETUP_DRAFT_STORAGE_KEY, undefined);
}
