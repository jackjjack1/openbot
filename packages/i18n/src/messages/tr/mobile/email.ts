import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "İleti içeriği",
  "mobile.email.thread.showPictures": "Resimleri göster",
} as const satisfies PartialTranslation<typeof source>;
