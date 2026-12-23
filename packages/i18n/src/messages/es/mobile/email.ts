import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/email";

export const messages = {
  "mobile.email.thread.content": "Contenido del mensaje",
  "mobile.email.thread.showPictures": "Mostrar imágenes",
} as const satisfies PartialTranslation<typeof source>;
