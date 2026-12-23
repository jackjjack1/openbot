import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Borrador guardado sin adjuntos",
  "mobile.emailCompose.saveWithoutAttachments": "Guardar sin adjuntos",
} as const satisfies PartialTranslation<typeof source>;
