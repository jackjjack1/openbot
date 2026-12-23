import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "OpenBot gagal dimulai",
  "startup.failedBody":
    "{message}\n\nData lokal Anda tidak direset atau ditimpa. Lihat langkah pemulihan di panduan pemecahan masalah.",
  "startup.damagedDataBody":
    "Data OpenBot di komputer ini rusak dan OpenBot tidak dapat membukanya. Data lokal Anda tidak direset atau ditimpa.\n\nJangan hapus folder data OpenBot. Buat salinan folder sebelum mencoba lagi. Jika OpenBot tidak terbuka setelah beberapa kali dicoba, jendela pemulihan akan muncul. Di sana Anda dapat mengekspor data diagnostik dan mengirim filenya bersama laporan Anda.",
  "startup.archiveChangedTitle": "File OpenBot berubah",
  "startup.archiveChangedBody":
    "Program lain mengubah file app.asar milik OpenBot. OpenBot masih berjalan, tetapi tidak akan bisa dibuka lagi setelah Anda keluar.\n\nUntuk memperbaiki OpenBot, pasang ulang aplikasinya. Data lokal Anda tetap tersimpan.",
  "startup.archiveChangedDownload": "Unduh OpenBot",
  "startup.filesDamagedBody":
    "Beberapa file OpenBot rusak atau hilang.\n\nUntuk memperbaiki OpenBot, pasang ulang aplikasinya. Data lokal Anda tetap tersimpan.",
  "startup.newerDataUpdatingTitle": "Memperbarui OpenBot",
  "startup.newerDataUpdatingBody":
    "Versi OpenBot yang lebih baru menyimpan data Anda. OpenBot akan memasang versi terbaru, lalu terbuka kembali.\n\nData lokal Anda tidak direset atau ditimpa.",
  "startup.newerDataTitle": "Pasang OpenBot terbaru",
  "startup.newerDataBody":
    "Versi OpenBot yang lebih baru menyimpan data Anda dan versi ini ({version}) tidak dapat membukanya. Pasang versi terbaru untuk membuka data Anda.\n\nData lokal Anda tidak direset atau ditimpa.",
  "startup.newerDataDownload": "Unduh OpenBot",
  "startup.newerDataGuide": "Buka panduan",
  "startup.newerDataQuit": "Keluar",
  "startup.newerDataLoopTitle": "OpenBot terbaru gagal dibuka",
  "startup.newerDataLoopBody":
    "Versi OpenBot yang lebih baru menyimpan data Anda dan versi ini ({version}) tidak dapat membukanya. OpenBot {loopVersion} berhenti sebelum terbuka beberapa kali berturut-turut sehingga tidak dipasang ulang.\n\nPasang versi yang lebih baru dari {loopVersion} saat tersedia. Untuk mendapatkan bantuan, buka panduan.\n\nData lokal Anda tidak direset atau ditimpa.",
  "startup.newerDataReleases": "Tampilkan rilis",
  "startup.windowBlockedTitle": "OpenBot gagal membuka jendelanya",
  "startup.windowBlockedBody":
    "Perangkat lunak keamanan di komputer ini mungkin memblokir jendela OpenBot. Pasang OpenBot versi terbaru, lalu jalankan kembali. Jika OpenBot masih tidak terbuka, tambahkan OpenBot.exe sebagai aplikasi tepercaya di perangkat lunak keamanan Anda. Smart App Control di Windows Security tidak menyediakan pengaturan ini.\n\nData lokal Anda tidak direset atau ditimpa.",
  "startup.windowBlockedUpdatingBody":
    "Perangkat lunak keamanan di komputer ini mungkin memblokir jendela OpenBot. OpenBot akan memasang versi terbaru, lalu terbuka kembali.\n\nData lokal Anda tidak direset atau ditimpa.",
  "startup.recoveryWindowTitle": "Pemulihan OpenBot",
  "startup.recoveryTitle": "OpenBot gagal dibuka",
  "startup.recoveryBody": {
    other:
      "OpenBot {version} berhenti sebelum terbuka sebanyak {count} kali berturut-turut. Data lokal Anda tidak direset atau ditimpa.",
  },
  "startup.recoveryHint":
    "Coba lagi atau pasang versi terakhir yang berhasil dibuka. Untuk mendapatkan bantuan, ekspor data diagnostik dan kirim filenya bersama laporan Anda.",
  "startup.recoveryHintLatest":
    "OpenBot tidak menemukan versi lama yang dapat membuka data Anda. Coba lagi atau pasang versi terbaru. Untuk mendapatkan bantuan, ekspor data diagnostik dan kirim filenya bersama laporan Anda.",
  "startup.recoveryHintDamagedData":
    "Data OpenBot di komputer ini rusak. Versi OpenBot lain juga tidak dapat membukanya. Jangan hapus folder data. Buka folder itu dan buat salinan. Lalu ekspor data diagnostik dan kirim filenya bersama laporan Anda.",
  "startup.recoveryRetry": "Coba lagi",
  "startup.recoveryPreviousVersion": "Unduh versi sebelumnya",
  "startup.recoveryLatestVersion": "Unduh versi terbaru",
  "startup.recoveryExportDiagnostics": "Ekspor data diagnostik",
  "startup.recoveryOpenDataFolder": "Buka folder data",
  "startup.recoveryQuit": "Keluar",
  "startup.recoveryDiagnosticsSaved": "File diagnostik disimpan.",
  "startup.recoveryActionFailed": "OpenBot gagal melakukan tindakan ini.",
  "startup.databaseCheckTitle": "Memeriksa basis data",
  "startup.databaseCheckBody":
    "OpenBot memeriksa data Anda sebelum dibuka. Untuk basis data besar, proses ini dapat memakan waktu beberapa menit.",
} as const satisfies PartialTranslation<typeof source>;
