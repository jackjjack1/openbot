import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "添付ファイルなしで下書きを保存しました",
  "mobile.emailCompose.saveWithoutAttachments": "添付ファイルなしで保存",
} as const satisfies PartialTranslation<typeof source>;
