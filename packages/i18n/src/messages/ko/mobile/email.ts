import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "메시지 내용",
  "mobile.email.thread.showPictures": "이미지 표시",
} as const satisfies PartialTranslation<typeof source>;
