import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Concept opgeslagen zonder bijlagen",
  "mobile.emailCompose.saveWithoutAttachments": "Opslaan zonder bijlagen",
} as const satisfies PartialTranslation<typeof source>;
