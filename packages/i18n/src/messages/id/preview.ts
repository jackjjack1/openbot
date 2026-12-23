import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/preview";

export const messages = {
  "preview.panel.label": "Pratinjau file",
  "preview.panel.resize": "Ubah ukuran pratinjau file",
  "preview.panel.copy": "Salin teks file",
  "preview.panel.openExternally": "Buka file di aplikasi lain",
  "preview.panel.download": "Unduh file",
  "preview.panel.reveal": "Tampilkan file di Finder",
  "preview.panel.transfer.title": "Mengunduh dari server",
  "preview.panel.transfer.speed": "{size}/dtk",
  "preview.panel.transfer.timeLeft": "Tersisa {time}",
  "preview.panel.close": "Tutup pratinjau file",
  "preview.panel.back": "Kembali",
  "preview.panel.rawMarkdown": "Tampilkan sumber Markdown",
  "preview.panel.rawHtml": "Tampilkan sumber HTML",
  "preview.panel.wrapLines": "Bungkus baris panjang",
  "preview.folder.empty": "Folder ini kosong.",
  "preview.folder.truncated": "Hanya {limit} item pertama yang ditampilkan.",
  "preview.truncated": "Pratinjau dipotong setelah {limit} karakter.",
  "preview.unavailable": "Pratinjau tidak tersedia.",
  "preview.unsupported.title": "Pratinjau tidak tersedia",
  "preview.unsupported.description": "Jenis file ini dapat dibuka di aplikasi bawaannya.",
  "preview.unsupported.openExternally": "Buka di aplikasi lain",
  "preview.tooLarge.title": "File terlalu besar untuk ditampilkan dalam pratinjau",
  "preview.tooLarge.description":
    "Ukuran maksimum untuk pratinjau adalah 100 MB. Anda dapat membuka file ini di aplikasi bawaannya.",
  "preview.spreadsheet.readFailed": "Gagal membaca spreadsheet ini.",
  "preview.spreadsheet.tooLarge":
    "Spreadsheet ini terlalu besar untuk ditampilkan dalam pratinjau. Buka atau unduh file untuk melihatnya secara lengkap.",
  "preview.spreadsheet.truncated": "Pratinjau dibatasi hingga {rows} baris dan {columns} kolom pertama.",
  "preview.spreadsheet.editCell": "Edit sel {cell}",
  "preview.spreadsheet.readCellFailed": "Gagal membaca sel ini.",
  "preview.spreadsheet.saveCellFailed": "Gagal menyimpan sel ini.",
  "preview.document.readFailed": "Gagal membaca dokumen ini.",
  "preview.document.empty": "Tidak ada teks yang dapat ditampilkan di dokumen ini.",
  "preview.document.truncated": "Pratinjau hanya menampilkan bagian awal dokumen.",
} as const satisfies PartialTranslation<typeof source>;
