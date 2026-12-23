import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/reference";

export const messages = {
  "error.reference.label": "Kode: {code}",
  "error.reference.copy": "Salin kode kesalahan",
  "error.reference.copied": "Kode kesalahan disalin",
} as const satisfies PartialTranslation<typeof source>;
