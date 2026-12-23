import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "เนื้อหาข้อความ",
  "mobile.email.thread.showPictures": "แสดงรูปภาพ",
} as const satisfies PartialTranslation<typeof source>;
