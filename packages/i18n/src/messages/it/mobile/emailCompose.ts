import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Bozza salvata senza allegati",
  "mobile.emailCompose.saveWithoutAttachments": "Salva senza allegati",
} as const satisfies PartialTranslation<typeof source>;
