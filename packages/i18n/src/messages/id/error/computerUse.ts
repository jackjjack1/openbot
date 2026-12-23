import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/computerUse";

export const messages = {
  "error.computerUse.noAppToDrag": "Versi OpenBot ini tidak memiliki aplikasi yang dapat diseret.",
  "error.computerUse.helpWindowChanged": "Jendela bantuan izin berubah sebelum penyeretan dimulai.",
  "error.computerUse.noAppToShow": "Versi OpenBot ini tidak memiliki aplikasi yang dapat ditampilkan.",
  "error.computerUse.noDriver": "Komputer ini tidak memiliki driver Kendali Komputer.",
  "error.computerUse.socketPathTooLong":
    "Panjang jalur soket Kendali Komputer adalah {length} karakter, sedangkan sistem ini mengizinkan {limit} karakter.",
  "error.computerUse.socketDirectoryNotDirectory": "Direktori soket Kendali Komputer {path} bukan direktori.",
  "error.computerUse.socketDirectoryOtherOwner": "Direktori soket Kendali Komputer {path} milik pengguna lain.",
  "error.computerUse.socketDirectoryShared": "Direktori soket Kendali Komputer {path} dapat diakses pengguna lain.",
  "error.computerUse.socketNotReady": "Koneksi tidak diterima dalam {seconds} detik. {reason}",
  "error.computerUse.stoppedByUser":
    "Pengguna menghentikan Kendali Komputer untuk agen ini. Jangan gunakan Kendali Komputer lagi dalam giliran ini.",
} as const satisfies PartialTranslation<typeof source>;
