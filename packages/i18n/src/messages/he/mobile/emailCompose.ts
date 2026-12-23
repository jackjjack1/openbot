import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "הטיוטה נשמרה ללא קבצים מצורפים",
  "mobile.emailCompose.saveWithoutAttachments": "שמירה ללא קבצים מצורפים",
} as const satisfies PartialTranslation<typeof source>;
