import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "Nachrichteninhalt",
  "mobile.email.thread.showPictures": "Bilder zeigen",
} as const satisfies PartialTranslation<typeof source>;
