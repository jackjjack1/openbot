import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "Contenuto del messaggio",
  "mobile.email.thread.showPictures": "Mostra immagini",
} as const satisfies PartialTranslation<typeof source>;
