import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/kind";

export const messages = {
  "error.kind.network": "Gagal terhubung. Periksa koneksi Anda dan coba lagi.",
  "error.kind.timeout": "Permintaan terlalu lama. Periksa apakah tindakan sudah selesai sebelum mencoba lagi.",
  "error.kind.storage":
    "Ruang penyimpanan tidak cukup. Kosongkan sebagian ruang di komputer yang menjalankan OpenBot, lalu coba lagi.",
  "error.kind.databaseBusy":
    "OpenBot tidak dapat menyimpan karena basis datanya sedang sibuk. Tunggu sebentar, lalu coba lagi. Program lain di komputer yang menjalankan OpenBot dapat menjadi penyebabnya.",
  "error.kind.filePermission":
    "OpenBot tidak memiliki izin untuk menyelesaikan tindakan ini. Periksa izin file atau folder, lalu coba lagi.",
  "error.kind.notFound":
    "File atau folder yang diperlukan tidak ditemukan. Pulihkan atau pilih yang lain, lalu coba lagi.",
  "error.kind.readOnly": "Folder ini hanya dapat dibaca. Pilih folder yang dapat Anda tulisi, lalu coba lagi.",
  "error.kind.conflict": "Item dengan nama ini sudah ada. Pilih nama lain, lalu coba lagi.",
  "error.kind.auth": "Autentikasi gagal. Periksa akun atau koneksi server Anda, lalu coba lagi.",
  "error.kind.permission": "Anda tidak memiliki izin untuk menyelesaikan tindakan ini. Minta akses kepada pemilik.",
  "error.kind.rateLimit": "Terlalu banyak permintaan. Tunggu sebentar, lalu coba lagi.",
  "error.kind.service": "Layanan tidak tersedia. Tunggu sebentar, lalu coba lagi.",
  "error.kind.clock":
    "Koneksi aman gagal. Tanggal atau waktu di komputer yang menjalankan OpenBot mungkin salah. Perbaiki tanggal dan waktu, lalu coba lagi.",
  "error.kind.interrupted": "Koneksi ditutup sebelum jawaban selesai. Kirim ulang pesan Anda.",
} as const satisfies PartialTranslation<typeof source>;
