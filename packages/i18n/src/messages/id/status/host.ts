import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "OpenBot ini telah didaftarkan untuk akses WebRTC.",
  "status.host.keyRotated": "Kunci server berubah. Perangkat tidak perlu dipasangkan ulang.",
  "status.host.identityUpdated": "Identitas server diperbarui.",
  "status.host.starting": "Memulai host WebRTC…",
  "status.host.ready": "OpenBot ini siap menerima koneksi WebRTC.",
  "status.host.readyEmailSubject": "Server OpenBot Anda siap",
  "status.host.readyEmailTitle": "Server Anda siap",
  "status.host.readyEmailInstructions":
    "Masuk ke OpenBot dengan alamat email ini. Lalu pilih {name} dari daftar server Anda.",
  "status.host.readyEmailOpen": "Buka OpenBot",
  "status.host.readyEmailHelp": "Perlu bantuan? Balas email ini.",
  "status.host.readyEmailFooter": "Anda menerima email ini karena memesan server khusus.",
  "status.host.signalLost": "Perangkat lain belum dapat menjangkau OpenBot ini. OpenBot sedang menghubungkan kembali.",
  "status.host.stopping": "Menjadikan OpenBot ini pribadi…",
  "status.host.private": "OpenBot ini bersifat pribadi.",
  "status.host.removed": "OpenBot ini telah dihapus dari akun Anda. Publikasikan lagi untuk membagikannya.",
} as const satisfies PartialTranslation<typeof source>;
