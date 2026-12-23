import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "Contenu du message",
  "mobile.email.thread.showPictures": "Afficher les images",
} as const satisfies PartialTranslation<typeof source>;
