import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/sharedTable";

export const messages = {
  "sharedTable.title": "Tabel",
  "sharedTable.description":
    "Data yang disimpan agen di antara tugas beserta agen yang membuat setiap kumpulan catatan",
  "sharedTable.close": "Tutup tabel",
  "sharedTable.loading": "Memuat tabel…",
  "sharedTable.empty":
    "Belum ada tabel. Agen membuat tabel sendiri jika suatu tugas memerlukan catatan di antara giliran. Semua agen dapat menggunakannya.",
  "sharedTable.loadFailed": "Gagal memuat tabel.",
  "sharedTable.deleteFailed": "Gagal menghapus ini.",
  "sharedTable.madeOutside": "Dibuat di luar OpenBot · agen mana pun dapat menghapusnya",
  "sharedTable.keptBy": "Disimpan oleh {name}",
  "sharedTable.keptByDeleted": "Disimpan oleh agen yang sudah tidak ada",
  "sharedTable.deleteName": "Hapus {name}",
  "sharedTable.confirmDelete": "Hapus untuk semua agen? Catatan tidak dapat dipulihkan.",
  "sharedTable.notCounted": "tidak dihitung",
  "sharedTable.records": { other: "{count} catatan" },
} as const satisfies PartialTranslation<typeof source>;
