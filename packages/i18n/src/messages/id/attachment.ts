import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/attachment";

export const messages = {
  "attachment.openFile": "Buka file",
  "attachment.preview": "Pratinjau {name}",
  "attachment.notFound": "File tidak ditemukan",
  "attachment.download": "Unduh {name}",
  "attachment.downloadProgress": "{received} dari {total}",
  "attachment.stopDownload": "Hentikan unduhan {name}, {percent}%",
  "attachment.downloadFailed": "Unduhan gagal",
  "attachment.retryDownload": "Coba unduh {name} lagi",
  "attachment.open": "Buka {name}",
  "attachment.loadMedia": "Putar {name}",
  "attachment.previewUnavailable": "Pratinjau tidak tersedia.",
  "attachment.error.preview": "Gagal menampilkan pratinjau {name}. Coba lagi.",
  "attachment.error.download": "Gagal mengunduh lampiran. Coba lagi.",
  "attachment.error.open": "Gagal membuka atau menyimpan lampiran ini. Coba lagi.",
  "attachment.error.openFile": "Gagal membuka file ini. Coba lagi.",
  "attachment.error.fileFallback": "File",
  "attachment.error.fileNotFound":
    "“{name}” tidak ditemukan di jalur ini. File mungkin sudah dipindahkan atau dihapus.",
  "attachment.error.linkBesideOriginal":
    "Tautan ini mengacu pada lokasi file asli, sedangkan lampiran tidak menyimpan struktur foldernya. Minta agen juga mengirim file yang ditautkan atau buka file asli dari folder agen.",
  "attachment.error.previewFile": "Gagal menampilkan pratinjau “{name}”. Coba lagi.",
} as const satisfies PartialTranslation<typeof source>;
