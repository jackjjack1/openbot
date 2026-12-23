import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "邮件内容",
  "mobile.email.thread.showPictures": "显示图片",
} as const satisfies PartialTranslation<typeof source>;
