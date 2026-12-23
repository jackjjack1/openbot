import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "תוכן ההודעה",
  "mobile.email.thread.showPictures": "הצגת תמונות",
} as const satisfies PartialTranslation<typeof source>;
