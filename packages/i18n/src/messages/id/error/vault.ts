import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/vault";

export const messages = {
  "error.vault.unavailable":
    "Komputer ini tidak memiliki penyimpanan rahasia sehingga Brankas tidak dapat menyimpan item.",
  "error.vault.unreadable": "File Brankas tidak dapat dibaca. Reset Brankas agar dapat menggunakannya lagi.",
  "error.vault.tooLarge": "Brankas penuh. Hapus beberapa item, lalu coba lagi.",
  "error.vault.itemMissing": "Item ini sudah tidak ada di Brankas.",
  "error.vault.valueTooLong": "Salah satu nilai terlalu panjang.",
  "error.vault.websiteInvalid": "Masukkan alamat situs web HTTP atau HTTPS.",
  "error.vault.passwordRequired": "Masukkan kata sandi.",
  "error.vault.twoStepKeyInvalid":
    "Ini bukan kunci verifikasi dua langkah. Masukkan kunci penyiapan atau tautan otpauth:// situs.",
  "error.vault.cardNumberInvalid": "Masukkan nomor kartu yang valid.",
  "error.vault.securityCodeInvalid": "Masukkan kode keamanan 3 atau 4 digit.",
  "error.vault.expiryInvalid": "Masukkan bulan dan tahun kedaluwarsa yang valid.",
  "error.vault.contactEmpty": "Masukkan nama, alamat, nomor telepon, atau alamat email.",
  "error.vault.contactMissing": "Kontak penagihan sudah tidak ada di Brankas.",
  "error.vault.apiKeyRequired": "Masukkan kunci API.",
  "error.vault.apiKeyNameInvalid":
    "Masukkan nama variabel yang diawali huruf dan hanya berisi huruf kapital A–Z, angka, dan _, misalnya OPENAI_API_KEY.",
  "error.vault.apiKeyNameTaken": "Brankas sudah memiliki kunci API dengan nama variabel ini.",
  "error.vault.apiKeyAgentTaken": "Salah satu agen yang Anda pilih sudah memiliki kunci API dengan nama variabel ini.",
  "error.vault.agentsRequired": "Pilih minimal satu agen.",
  "error.vault.csvInvalid": "File ini bukan hasil ekspor kata sandi dalam format CSV.",
  "error.vault.csvTooLarge": "File CSV terlalu besar.",
} as const satisfies PartialTranslation<typeof source>;
