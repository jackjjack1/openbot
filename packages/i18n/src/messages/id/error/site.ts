import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/site";

export const messages = {
  "error.site.absolutePath": "Pilih jalur absolut direktori situs.",
  "error.site.rootSymlink": "Tautan simbolis tidak diizinkan di situs yang dihosting.",
  "error.site.notDirectory": "Sumber situs harus berupa direktori.",
  "error.site.outsideWorkspace": "Situs harus berada di ruang kerja agen ini atau di OpenBot Shared.",
  "error.site.packageJsonInvalid": "File package.json situs tidak valid.",
  "error.site.astroServerOutput": "Astro harus menggunakan keluaran statis.",
  "error.site.astroAdapter": "Adaptor server Astro dan integrasi React tidak diizinkan.",
  "error.site.astroApiRoutes": "Rute API dan tindakan server Astro tidak diizinkan.",
  "error.site.astroMiddleware": "Middleware dan kode sumber server Astro tidak diizinkan.",
  "error.site.astroNotBuilt":
    "Jalankan build proyek Astro terlebih dahulu. Direktori dist/ hasil build harus sudah ada.",
  "error.site.astroDistNotDirectory": "dist/ Astro harus berupa direktori nyata.",
  "error.site.astroDistOutside": "dist/ Astro harus tetap berada di dalam direktori proyek.",
  "error.site.directoryOutsideRoot": "Direktori situs harus tetap berada di dalam direktori utama sumber.",
  "error.site.siteTooLarge": "Ukuran situs melebihi batas 2 MB.",
  "error.site.missingIndex": "Direktori utama situs harus berisi index.html.",
  "error.site.symlink": "Tautan simbolis tidak diizinkan: {name}",
  "error.site.unsupportedEntry": "Entri situs tidak didukung: {name}",
  "error.site.tooManyFiles": "Satu situs dapat memuat maksimal {limit} file.",
  "error.site.hiddenFile": "File tersembunyi tidak diizinkan: {path}",
  "error.site.unsafePath": "Jalur file ini tidak diizinkan: {path}",
  "error.site.secretFile": "Kredensial, kunci pribadi, dan kode sumber server tidak diizinkan: {path}",
  "error.site.fileType": "Jenis file ini tidak diizinkan: {path}",
  "error.site.fileOutsideRoot": "File situs harus tetap berada di dalam direktori utama sumber: {path}",
  "error.site.fileTooLarge": "Ukuran file melebihi batas 1 MB: {path}",
  "error.site.uploadReleased":
    "OpenBot telah membebaskan slot situs. Saat Anda menerbitkan lagi, unggahan akan dimulai dari awal. {reason}",
  "error.site.uploadUnconfirmed":
    "Periksa daftar situs. Jika situs tidak ada, biarkan OpenBot tetap berjalan dan coba lagi di komputer atau server yang sama dengan file dan pengaturan yang sama. Unggahan dapat dilanjutkan. Unggahan yang belum selesai dapat memakai slot hingga {minutes} menit tanpa muncul di daftar. Situs lain dapat memakai slot itu lebih cepat. {reason}",
  "error.site.hiddenUploadLimit":
    "Unggahan yang belum selesai memakai slot hingga {minutes} menit dan tidak ada di daftar situs. Untuk menyelesaikannya, terbitkan lagi file yang sama. {reason}",
  "error.site.notListedHere":
    "Server ini tidak menemukan situs ini. Situs mungkin milik server lain atau akun OpenBot lain, sudah kedaluwarsa, atau dihapus. Minta agen di server yang memublikasikannya, atau publikasikan situs baru dengan alamat baru.",
  "error.site.serverLimit": {
    other:
      "Server ini telah mencapai batas {count} situs aktif. Untuk memublikasikan situs lain, hapus satu situs atau gunakan server cloud dengan paket yang menyediakan lebih banyak situs.",
  },
  "error.site.sharedLimit":
    "Server tanpa paket di akun Anda berbagi kuota situs aktif dan seluruh kuota sudah digunakan. Untuk memublikasikan situs di sini, hapus satu situs di salah satu server tersebut, tambahkan pengguna ke lisensi Anda, atau gunakan server cloud dengan paket yang menyediakan lebih banyak situs.",
  "error.site.accountLimit":
    "Akun Anda telah mencapai batas {count} situs aktif di seluruh servernya. Untuk memublikasikan situs lain, hapus satu situs.",
  "error.site.unlinkedLimit": {
    other:
      "Komputer ini bukan server dan akunnya telah mencapai batas {count} situs aktif. Untuk memublikasikan situs lain, hapus satu situs atau gunakan server cloud dengan paket yang menyediakan lebih banyak situs.",
  },
} as const satisfies PartialTranslation<typeof source>;
