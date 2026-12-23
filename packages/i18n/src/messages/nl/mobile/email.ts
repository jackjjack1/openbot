import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "Inhoud van het bericht",
  "mobile.email.thread.showPictures": "Afbeeldingen tonen",
} as const satisfies PartialTranslation<typeof source>;
