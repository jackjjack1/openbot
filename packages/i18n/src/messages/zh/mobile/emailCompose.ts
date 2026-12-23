import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "草稿已保存，不含附件",
  "mobile.emailCompose.saveWithoutAttachments": "保存但不含附件",
} as const satisfies PartialTranslation<typeof source>;
