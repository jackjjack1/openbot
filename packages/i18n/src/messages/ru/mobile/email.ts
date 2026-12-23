import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "Содержимое письма",
  "mobile.email.thread.showPictures": "Показать изображения",
} as const satisfies PartialTranslation<typeof source>;
