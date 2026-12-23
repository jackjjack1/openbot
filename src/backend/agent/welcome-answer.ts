import type { ConversationMessage } from "@openbot/contracts/ipc";

const WELCOME_ANSWER_PREFIX = "welcome-answer:";

export function welcomeAnswerMessageId(turnId: string, promptId: string | number): string {
  return `${WELCOME_ANSWER_PREFIX}${turnId}:${promptId}`;
}

export function isWelcomeAnswer(message: ConversationMessage): boolean {
  return message.id.startsWith(WELCOME_ANSWER_PREFIX);
}
