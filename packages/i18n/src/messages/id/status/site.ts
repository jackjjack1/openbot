import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/site";

export const messages = {
  "status.site.protectedTitle": "Halaman terlindungi",
  "status.site.passwordPrompt": "Halaman ini memerlukan kata sandi.",
  "status.site.passwordLabel": "Kata sandi halaman",
  "status.site.open": "Buka",
  "status.site.wrongPassword": "Kata sandi salah.",
  "status.site.unsupported": "Browser ini tidak dapat membuka halaman ini.",
  "status.site.showPassword": "Tampilkan kata sandi",
  "status.site.hidePassword": "Sembunyikan kata sandi",
  "status.site.encryptedNote": "Halaman ini dienkripsi. Hanya kata sandi yang dapat membukanya.",
  "status.site.publishDashboard": "Publikasikan versi terbaru “{title}” untuk siapa saja yang memiliki tautan?",
  "status.site.publishLockedDashboard": "Publikasikan versi terbaru “{title}” dengan kata sandi?",
  "status.site.stopDashboard": "Hentikan penerbitan “{title}”?",
  "status.site.deleteDashboard": "Hapus “{title}” untuk semua anggota? Tindakan ini tidak dapat dibatalkan.",
} as const satisfies PartialTranslation<typeof source>;
