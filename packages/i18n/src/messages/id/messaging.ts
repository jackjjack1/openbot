import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/messaging";

export const messages = {
  "messaging.help.invalid_token":
    "Slack tidak lagi menerima OpenBot di ruang kerja ini. Instalasi OpenBot mungkin sudah dihapus. Hubungkan kembali ruang kerja.",
  "messaging.help.secret_storage_unavailable":
    "OpenBot tidak dapat membaca token yang tersimpan di komputer ini. Putuskan koneksi ruang kerja, lalu hubungkan kembali.",
  "messaging.help.relay_unavailable":
    "OpenBot tidak dapat menerima peristiwa Slack di komputer ini. Masuk, beri nama komputer ini di Pengaturan server, dan biarkan OpenBot tetap terbuka.",
  "messaging.help.not_linked":
    "Ruang kerja ini belum ditautkan ke server ini. Pilih Hubungkan kembali untuk menautkannya.",
  "messaging.discordHelp.invalid_token":
    "Discord tidak lagi menerima OpenBot di server Discord ini. OpenBot mungkin sudah dihapus. Hubungkan kembali server Discord.",
  "messaging.discordHelp.secret_storage_unavailable":
    "OpenBot tidak dapat membaca token yang tersimpan di komputer ini. Putuskan koneksi server Discord, lalu hubungkan kembali.",
  "messaging.discordHelp.relay_unavailable":
    "OpenBot tidak dapat menerima peristiwa Discord di komputer ini. Masuk, beri nama komputer ini di Pengaturan server, dan biarkan OpenBot tetap terbuka.",
  "messaging.discordHelp.not_linked":
    "Server Discord ini belum ditautkan ke server OpenBot ini. Pilih Hubungkan kembali untuk menautkannya.",
} as const satisfies PartialTranslation<typeof source>;
