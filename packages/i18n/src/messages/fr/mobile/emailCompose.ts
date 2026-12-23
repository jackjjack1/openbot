import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Brouillon enregistré sans pièces jointes",
  "mobile.emailCompose.saveWithoutAttachments": "Enregistrer sans pièces jointes",
} as const satisfies PartialTranslation<typeof source>;
