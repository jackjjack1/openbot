import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/skill";

export const messages = {
  "error.skill.symlinks": "Paket keahlian tidak boleh berisi tautan simbolis.",
  "error.skill.expandedTooLarge": "Ukuran keahlian setelah diekstrak harus kurang dari {limit} MB.",
  "error.skill.irregularEntry": "Paket keahlian hanya boleh berisi file dan folder biasa.",
  "error.skill.packageTooLarge": "Ukuran paket keahlian harus kurang dari {limit} MB.",
  "error.skill.missingSkillFile": "Direktori utama paket keahlian harus berisi SKILL.md.",
  "error.skill.frontmatterMissing": "SKILL.md harus diawali dengan frontmatter YAML.",
  "error.skill.metadataInvalid": "Metadata SKILL.md tidak valid.",
  "error.skill.nameAndDescriptionRequired": "SKILL.md memerlukan nama dan deskripsi yang valid.",
  "error.skill.zipInvalid": "ZIP yang dipilih tidak valid.",
  "error.skill.fileCountInvalid": "Jumlah file dalam paket keahlian tidak valid.",
  "error.skill.slugInvalid": "Nama keahlian tidak dapat menghasilkan slug yang valid.",
  "error.skill.tooManyFiles": "Satu keahlian dapat memuat maksimal {limit} file.",
  "error.skill.unsafeFile": "Paket keahlian berisi file yang tidak aman: {name}",
  "error.skill.markdownTooLarge": "Ukuran SKILL.md melebihi 256 KB.",
  "error.skill.markdownUnreadable": "Gagal membaca SKILL.md.",
  "error.skill.frontmatterInvalid": "Frontmatter SKILL.md bukan YAML yang valid.",
  "error.skill.descriptionLength": "SKILL.md memerlukan deskripsi sepanjang 1 hingga {limit} karakter.",
  "error.skill.nameMismatch": "SKILL.md harus memuat “name: {slug}” sesuai nama foldernya.",
  "error.skill.draftExpired": "Paket keahlian yang dipilih kedaluwarsa. Pilih lagi.",
  "error.skill.localHasNoVersion": "Ada keahlian lokal yang belum memiliki versi terpublikasi.",
  "error.skill.publishLocalFirst": "Publikasikan keahlian lokal secara terpisah sebelum memublikasikan agen ini.",
  "error.skill.bundleMismatch": "Keahlian yang diunduh tidak sesuai dengan catatan katalog yang ditandatangani.",
  "error.skill.metadataMismatch": "Metadata keahlian yang diunduh tidak sesuai dengan katalog.",
  "error.skill.folderTaken": "Keahlian lain yang terinstal menggunakan nama folder ini.",
  "error.skill.replaceModified": "Keahlian ini memiliki perubahan lokal. Konfirmasi penggantian untuk melanjutkan.",
  "error.skill.removeModified": "Keahlian ini memiliki perubahan lokal. Konfirmasi penghapusan untuk menghapusnya.",
  "error.skill.notFound": "Keahlian tidak ditemukan.",
  "error.skill.disableModified":
    "Keahlian ini memiliki perubahan lokal. Simpan atau selaraskan kedua salinan penyedia sebelum menonaktifkannya.",
  "error.skill.disableDifferentChanges":
    "Keahlian ini diubah dengan dua cara yang berbeda. Minta agen menyimpan satu versi saja, lalu nonaktifkan keahlian ini lagi.",
  "error.skill.disableNeedsRepair": "Keahlian ini perlu diperbaiki sebelum dapat dinonaktifkan.",
  "error.skill.enableNeedsRepair": "Keahlian ini perlu diperbaiki sebelum dapat diaktifkan.",
  "error.skill.providerFolderOccupied":
    "Folder penyedia keahlian ini sudah terisi. Pindahkan atau selaraskan filenya sebelum mengaktifkan keahlian.",
  "error.skill.chooseLocalAgent": "Pilih agen lokal terlebih dahulu.",
  "error.skill.localLibraryUnavailable": "Pustaka keahlian lokal tidak tersedia.",
  "error.skill.lockInvalid": "Catatan keahlian yang terinstal tidak valid dan dibiarkan tanpa perubahan.",
  "error.skill.installPathSymlink": "Jalur instalasi keahlian tidak boleh berisi tautan simbolis.",
  "error.skill.duplicateSlug": "Dua keahlian bernama “{slug}”. Ganti nama salah satunya sebelum memublikasikan.",
  "error.skill.publishNeedsRepair": "{name} memiliki perubahan lokal atau perlu diperbaiki sebelum dipublikasikan.",
  "error.skill.publishUntracked":
    "{name} diinstal sebelum pelacakan versi persis tersedia. Perbarui atau perbaiki sebelum memublikasikannya.",
  "error.skill.tooManySkills": "Agen dapat memiliki maksimal {limit} keahlian.",
  "error.skill.ownSkillExists":
    "Agen ini sudah memiliki keahlian sendiri bernama {slug}. Minta agen mengganti nama atau menghapus keahlian itu, lalu tambahkan keahlian ini lagi.",
  "error.skill.managedSlug":
    "OpenBot memberi setiap agen keahlian {slug} sendiri. Gunakan nama lain untuk keahlian ini.",
  "error.skill.templateMarkdownTooLarge":
    "{name}: ukuran SKILL.md melebihi 64 KB. Persingkat isinya sebelum memublikasikan.",
  "error.skill.localNoRevisions": "Keahlian lokal belum memiliki revisi yang dipublikasikan.",
  "error.skill.localNotFound": "Keahlian lokal ini tidak ada. Periksa ID-nya di daftar keahlian lokal.",
  "error.skill.localRevisionNotFound":
    "Keahlian lokal ini tidak memiliki revisi {revision}. Revisi terbaru adalah {latest}.",
  "error.skill.localRevisionAhead":
    "Revisi {revision} keahlian ini belum ada. Revisi terbaru adalah {latest}. Atur expectedRevision ke {latest}.",
  "error.skill.localRevisionChanged":
    "Keahlian ini berubah setelah revisi {revision}. Revisi terbaru adalah {latest}. Baca sebelum merevisinya.",
  "error.skill.localNameTaken": "Keahlian lokal dengan nama ini sudah ada. Revisi keahlian yang ada.",
  "error.skill.localNameClash":
    "Nama ini dan nama keahlian lokal “{name}” sama-sama menghasilkan “{slug}”. Untuk mengubah keahlian itu, revisi keahlian tersebut. Untuk menambahkan keahlian baru, ubah huruf Latin atau angka dalam nama ini.",
  "error.skill.localKeepName": "Jangan ubah nama keahlian saat merevisinya.",
  "error.skill.localRelativeFolder": "Gunakan jalur folder keahlian relatif di dalam ruang kerja agen saat ini.",
  "error.skill.localSourceOutside": "Sumber keahlian harus berada di dalam ruang kerja agen.",
  "error.skill.localSourceNotFolder": "Sumber keahlian harus berupa folder.",
  "error.skill.localMissingSkillFile": "Direktori utama folder keahlian harus berisi SKILL.md.",
  "error.skill.pathSymlink": "Jalur keahlian tidak boleh berisi tautan simbolis.",
  "error.skill.folderNotRead": "{provider} tidak membaca {folder}. Salin folder ini ke {target}.",
  "error.skill.githubLinkInvalid": "Tempelkan tautan ke repositori atau folder GitHub.",
  "error.skill.githubNotFound": "OpenBot tidak dapat membuka {repository}. Repositori bersifat pribadi atau tidak ada.",
  "error.skill.githubNoSkills": "Tidak ada SKILL.md di {folder}.",
  "error.skill.githubUnavailable": "OpenBot belum dapat membaca GitHub. Coba lagi nanti.",
  "error.skill.githubRateLimited": "GitHub membatasi frekuensi akses OpenBot tanpa akun. Coba lagi dalam satu jam.",
  "error.skill.githubTooLarge": "OpenBot tidak dapat membaca semua file di {repository}. Repositori terlalu besar.",
  "error.skill.githubHostTooOld": "Perbarui server ini untuk menambahkan keahlian dari GitHub.",
  "error.skill.publishGithub": "{name} berasal dari GitHub. Anda hanya dapat memublikasikan keahlian yang Anda buat.",
} as const satisfies PartialTranslation<typeof source>;
