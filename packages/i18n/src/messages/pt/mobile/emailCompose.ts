import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Rascunho salvo sem anexos",
  "mobile.emailCompose.saveWithoutAttachments": "Salvar sem anexos",
} as const satisfies PartialTranslation<typeof source>;
