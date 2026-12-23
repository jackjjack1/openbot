import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "บันทึกฉบับร่างโดยไม่รวมไฟล์แนบแล้ว",
  "mobile.emailCompose.saveWithoutAttachments": "บันทึกโดยไม่รวมไฟล์แนบ",
} as const satisfies PartialTranslation<typeof source>;
