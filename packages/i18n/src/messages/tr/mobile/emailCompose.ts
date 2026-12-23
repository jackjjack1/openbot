import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "Taslak ekler olmadan kaydedildi",
  "mobile.emailCompose.saveWithoutAttachments": "Ekler olmadan kaydet",
} as const satisfies PartialTranslation<typeof source>;
