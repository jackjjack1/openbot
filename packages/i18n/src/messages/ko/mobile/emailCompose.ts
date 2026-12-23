import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/emailCompose";

export const messages = {
  "mobile.emailCompose.savedWithoutAttachments": "첨부 파일 없이 임시 저장했습니다",
  "mobile.emailCompose.saveWithoutAttachments": "첨부 파일 없이 저장",
} as const satisfies PartialTranslation<typeof source>;
