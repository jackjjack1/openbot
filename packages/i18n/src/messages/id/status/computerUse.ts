import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/computerUse";

export const messages = {
  "status.computerUse.driverNotStarted": "Driver Kendali Komputer gagal dimulai. {reason}",
  "status.computerUse.driverStoppedBeforeAnswer": "Driver Kendali Komputer berhenti sebelum sempat merespons.",
  "status.computerUse.driverNoAnswer": "Driver Kendali Komputer tidak merespons. {reason}",
  "status.computerUse.driverStopped": "Driver Kendali Komputer berhenti.",
  "status.computerUse.unsupported": "Kendali Komputer tersedia di macOS, Windows, dan Linux.",
  "status.computerUse.driverMissing": "Versi OpenBot ini tidak menyertakan driver Kendali Komputer.",
  "status.computerUse.inputRefused":
    "Di desktop ini, OpenBot tidak dapat mengetik atau mengeklik di aplikasi lain. Untuk tugas di situs web, minta agen menggunakan browser OpenBot.",
  "status.computerUse.progressActing": "Menggunakan aplikasi di komputer ini…",
  "status.computerUse.progressDeciding": "Menentukan langkah berikutnya di aplikasi…",
} as const satisfies PartialTranslation<typeof source>;
