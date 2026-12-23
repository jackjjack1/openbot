import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/email";

export const messages = {
  "error.email.serverTooOld": "Server ini tidak mendukung Email. Perbarui OpenBot di komputer yang menjalankannya.",
  "error.email.tooLargeToSend": "Email ini terlalu besar untuk dikirim ke klien ini.",
  "error.email.auth": "Server email tidak menerima nama pengguna dan kata sandi ini.",
  "error.email.appPassword":
    "Penyedia ini memerlukan kata sandi aplikasi, bukan kata sandi biasa. Buat kata sandi aplikasi di pengaturan akun dan gunakan di sini.",
  "error.email.oauthOnly":
    "Penyedia ini hanya menerima metode masuknya sendiri, bukan kata sandi. OpenBot belum dapat terhubung dengannya.",
  "error.email.network":
    "OpenBot tidak dapat terhubung ke server email. Periksa nama server, port, dan koneksi internet.",
  "error.email.tls":
    "Server email tidak menyediakan koneksi aman yang valid. Periksa nama server dan pengaturan keamanan.",
  "error.email.timeout": "Server email tidak merespons tepat waktu. Coba lagi.",
  "error.email.server": "Server email menolak permintaan. Coba lagi nanti.",
  "error.email.keywords": "Server email ini tidak dapat menyimpan tag pada pesan.",
  "error.email.duplicate": "Item ini sudah ada.",
  "error.email.limit": "Jumlah kotak surat di server ini mencapai batas. Hapus satu sebelum menambah yang lain.",
  "error.email.missing": "Item ini sudah tidak ada. Muat ulang email.",
  "error.email.tooLarge": "Ukuran file terlalu besar. Kirim lebih sedikit file atau pilih file yang lebih kecil.",
  "error.email.filesGone": "File lampiran sudah tidak ada di server. Hapus dan lampirkan lagi.",
  "error.email.secretStorage": "OpenBot tidak dapat menyimpan kata sandi email di komputer ini.",
  "error.email.saveFailed": "OpenBot tidak dapat menyimpan pengaturan email di komputer ini.",
  "error.email.noReply": "Model tidak menulis balasan. Coba lagi.",
} as const satisfies PartialTranslation<typeof source>;
