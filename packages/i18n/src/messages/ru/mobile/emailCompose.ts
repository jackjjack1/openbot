import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Черновик сохранён без вложений",
  "mobile.emailCompose.saveWithoutAttachments": "Сохранить без вложений",
} as const satisfies PartialTranslation<typeof source>;
