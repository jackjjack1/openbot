import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "تم حفظ المسودة بدون مرفقات",
  "mobile.emailCompose.saveWithoutAttachments": "حفظ بدون مرفقات",
} as const satisfies PartialTranslation<typeof source>;
