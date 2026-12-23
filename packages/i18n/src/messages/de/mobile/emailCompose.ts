import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Entwurf ohne Anhänge gespeichert",
  "mobile.emailCompose.saveWithoutAttachments": "Ohne Anhänge speichern",
} as const satisfies PartialTranslation<typeof source>;
