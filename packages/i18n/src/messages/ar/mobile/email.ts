import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "محتوى الرسالة",
  "mobile.email.thread.showPictures": "إظهار الصور",
} as const satisfies PartialTranslation<typeof source>;
