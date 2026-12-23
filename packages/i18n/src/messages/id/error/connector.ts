import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/connector";

export const messages = {
  "error.connector.githubUnavailable": "Versi OpenBot ini tidak menyertakan GitHub App.",
  "error.connector.githubDenied": "Proses masuk ke GitHub ditolak.",
  "error.connector.githubCodeExpired": "Kode GitHub kedaluwarsa. Hubungkan kembali GitHub.",
  "error.connector.githubDeviceFlowDisabled": "GitHub App tidak mengizinkan proses masuk dengan perangkat.",
  "error.connector.githubClientUnknown": "GitHub tidak mengenali ID klien GitHub App ini.",
  "error.connector.githubUnexpected": "GitHub mengirim respons yang tidak sesuai: {detail}",
  "error.connector.githubUnreachable": "OpenBot tidak dapat menghubungi GitHub: {detail}",
  "error.connector.githubOffline":
    "OpenBot tidak dapat menghubungi GitHub. Periksa koneksi internet dan pengaturan DNS komputer atau server yang menjalankan OpenBot, lalu coba lagi.",
  "error.connector.githubExpired": "Koneksi GitHub kedaluwarsa. Hubungkan kembali GitHub.",
  "error.connector.githubTooManyAccounts":
    "OpenBot dapat menghubungkan maksimal {limit} akun GitHub. Hapus satu akun terlebih dahulu.",
  "error.connector.githubFileUnreadable": "File koneksi GitHub tidak dapat dibaca.",
  "error.connector.githubFileTooLarge": "File koneksi GitHub terlalu besar.",
  "error.connector.linkDenied": "Proses masuk ke Link ditolak.",
  "error.connector.linkCodeExpired": "Sesi masuk Link kedaluwarsa. Hubungkan kembali Link.",
  "error.connector.linkUnexpected": "Link mengirim respons yang tidak sesuai: {detail}",
  "error.connector.linkUnreachable": "OpenBot tidak dapat menghubungi Link: {detail}",
  "error.connector.linkExpired": "Koneksi Link kedaluwarsa. Hubungkan kembali Link.",
  "error.connector.linkNotConnected": "Link belum terhubung. Hubungkan di Pengaturan server > Brankas > Kartu.",
  "error.connector.linkNoCard": "Akun Link tidak memiliki kartu. Tambahkan kartu di Link.",
  "error.connector.linkFileUnreadable": "File koneksi Link tidak dapat dibaca.",
  "error.connector.linkFileTooLarge": "File koneksi Link terlalu besar.",
  "error.connector.nearSignIn": "Masuk ke OpenBot untuk menggunakan dompet kripto.",
  "error.connector.nearServiceUnavailable": "Layanan dompet kripto tidak tersedia. Coba lagi nanti.",
  "error.connector.nearWalletNotFound": "Dompet ini bukan milik akun atau server OpenBot ini.",
  "error.connector.nearWalletLimit": "Terlalu banyak dompet baru hari ini. Coba lagi besok.",
  "error.connector.nearProviderBusy": "NEAR Intents sedang tidak merespons. Coba lagi dalam beberapa menit.",
  "error.connector.nearNoWallet": "Dompet kripto belum disiapkan. Siapkan di Pengaturan server > Brankas > Kripto.",
  "error.connector.nearWalletExists": "Dompet kripto sudah disiapkan.",
  "error.connector.nearFrozen":
    "Pembayaran dari dompet kripto dijeda. Lanjutkan di Pengaturan server > Brankas > Kripto.",
  "error.connector.nearAgentNotAllowed":
    "Agen ini tidak dapat membayar dari dompet kripto. Aktifkan di Pengaturan server > Brankas > Kripto.",
  "error.connector.nearGrantExpired":
    "OpenBot tidak memiliki izin pembayaran untuk dompet kripto. Perbarui izin di Pengaturan server > Brankas > Kripto.",
  "error.connector.nearUnknownAsset": "Dompet kripto tidak memiliki aset {asset}.",
  "error.connector.nearAmountInvalid": "{amount} bukan jumlah yang valid untuk {asset}.",
  "error.connector.nearRecipientInvalid": "{recipient} bukan akun NEAR atau alamat dalam format chain:address.",
  "error.connector.nearRefused": "NEAR Intents Agent API menolak permintaan: {detail}",
  "error.connector.nearUnexpected": "NEAR Intents Agent API mengirim respons yang tidak sesuai: {detail}",
  "error.connector.nearUnreachable": "OpenBot tidak dapat menghubungi NEAR Intents Agent API: {detail}",
  "error.connector.nearFileUnreadable": "File dompet kripto tidak dapat dibaca.",
  "error.connector.nearFileTooLarge": "File dompet kripto terlalu besar.",
  "error.connector.nearSigningCanceled": "Penandatanganan dibatalkan.",
  "error.connector.nearSigningExpired": "Tanda tangan tidak tiba tepat waktu. Coba lagi.",
  "error.connector.nearSigningInvalid": "Tanda tangan dari browser tidak valid.",
  "error.connector.nearSigningBusy":
    "Ada permintaan tanda tangan lain yang menunggu di browser. Selesaikan atau batalkan terlebih dahulu.",
  "error.connector.nearPolicyCooldown": "Anda dapat mengubah aturan dompet lagi pada {time}.",
  "error.connector.nearPolicyPending": "Perubahan kebijakan tidak selesai. Coba lagi dalam beberapa menit.",
  "error.connector.nearDeclined": "Pemilik menolak pembayaran.",
  "error.connector.nearUncertain":
    "OpenBot tidak dapat memastikan apakah pembayaran sudah dikirim. Jangan bayar lagi. Pemilik dapat memeriksa riwayat dompet.",
  "error.connector.nearPaymentFailed": "Pembayaran gagal: {detail}",
  "error.connector.nearPaymentUnknown": "Pembayaran ini tidak lagi menunggu jawaban.",
  "error.connector.nearRuleFull": "Satu aturan pembayaran dapat memiliki maksimal {limit} penerima.",
  "error.connector.nearRulesFull": "Dompet dapat memiliki maksimal {limit} aturan pembayaran.",
  "error.connector.onePasswordCliMissing":
    "OpenBot tidak dapat menemukan CLI 1Password. Instal dan aktifkan integrasinya di aplikasi 1Password, atau gunakan token akun layanan.",
  "error.connector.onePasswordCliInstallFailed":
    "OpenBot gagal menginstal CLI 1Password. Periksa koneksi internet, lalu coba lagi.",
  "error.connector.onePasswordCliSignedOut":
    "CLI 1Password belum masuk. Aktifkan integrasinya di aplikasi 1Password, lalu hubungkan kembali.",
  "error.connector.onePasswordAppUnreachable":
    "OpenBot tidak dapat menghubungi aplikasi 1Password. Buka 1Password dan buka kuncinya. Di Settings > Developer, pastikan “Integrate with 1Password CLI” aktif. Lalu coba lagi.",
  "error.connector.onePasswordCliFailed": "CLI 1Password gagal: {detail}",
  "error.connector.onePasswordCliForbidden":
    "Akun 1Password Anda tidak mengizinkan pembuatan brankas bersama atau akun layanan. Minta izin kepada pemilik atau administrator akun, atau minta token akun layanan dan klik “Gunakan token”.",
  "error.connector.onePasswordUnexpected": "1Password mengirim respons yang tidak sesuai: {detail}",
  "error.connector.onePasswordTokenRejected": "1Password tidak menerima token akun layanan.",
  "error.connector.onePasswordUnreachable":
    "OpenBot tidak dapat menghubungi 1Password. Periksa koneksi internet, lalu coba lagi.",
  "error.connector.onePasswordRateLimited":
    "1Password menerima terlalu banyak permintaan. Tunggu beberapa menit, lalu coba lagi.",
  "error.connector.onePasswordRequestLimit":
    "1Password menerima terlalu banyak permintaan dari akun layanan. Coba lagi dalam 1 jam. Jika masih gagal, akun 1Password Anda telah mencapai batas harian. Coba lagi dalam 24 jam. Semua akun layanan di akun Anda dihitung dalam batas ini.",
  "error.connector.onePasswordNoVault":
    "Akun layanan tidak dapat membaca brankas apa pun. Berikan akses ke salah satu brankas, lalu coba lagi.",
  "error.connector.onePasswordReadFailed":
    "OpenBot tidak dapat membaca data masuk Anda di 1Password. Putuskan koneksi 1Password, lalu hubungkan kembali.",
  "error.connector.onePasswordFileUnreadable": "File koneksi 1Password tidak dapat dibaca.",
  "error.connector.onePasswordFileTooLarge": "File koneksi 1Password terlalu besar.",
  "error.connector.bitwardenFailed":
    "Gagal membaca Bitwarden. Instal CLI bw, masuk, buka kuncinya, lalu buat satu folder bernama Shared with OpenBot. Hubungkan dengan kunci sesi baru.",
  "error.connector.bitwardenCliMissing":
    "OpenBot tidak dapat menemukan CLI Bitwarden. Instal bw, pastikan bw berfungsi di terminal baru, lalu hubungkan kembali.",
  "error.connector.bitwardenFolderMissing":
    "Bitwarden harus memiliki tepat satu folder bernama Shared with OpenBot. Buat folder itu atau hapus duplikatnya, lalu hubungkan kembali.",
  "error.connector.bitwardenHostInput":
    "Masukkan alamat server HTTPS, client_id dan client_secret dari kunci API, serta kata sandi utama.",
  "error.connector.bitwardenHostFailed":
    "Gagal membuka Bitwarden di server ini. Periksa alamat server, kunci API, dan kata sandi utama. Pastikan ada satu folder bernama Shared with OpenBot. Lalu hubungkan kembali.",
  "error.connector.bitwardenHostSignInFailed":
    "Gagal masuk ke Bitwarden di server ini. Periksa alamat server dan kunci API, lalu hubungkan kembali.",
  "error.connector.bitwardenHostUnlockFailed":
    "Gagal membuka kunci Bitwarden di server ini. Periksa kata sandi utama, lalu hubungkan kembali.",
  "error.connector.bitwardenCliInstallFailed":
    "Gagal menginstal CLI Bitwarden di server ini. Periksa koneksi jaringannya, lalu hubungkan kembali.",
  "error.connector.bitwardenCliCannotStart":
    "CLI Bitwarden gagal dimulai di server ini. Hubungkan kembali. Jika masih gagal dimulai, pilih Bantuan > Laporkan masalah.",
  "error.connector.bitwardenCliOutdated":
    "Bitwarden menolak CLI Bitwarden di server ini karena versinya terlalu lama. Perbarui OpenBot di server ini, lalu hubungkan kembali. Jika Anda menginstal bw sendiri di server ini, perbarui juga bw.",
  "error.connector.bitwardenFileUnreadable": "File koneksi Bitwarden tidak dapat dibaca.",
  "error.connector.passwordManagerUnknown": "OpenBot tidak mengenali pengelola kata sandi ini.",
  "error.connector.passwordManagerMethod": "Pengelola kata sandi ini tidak dapat terhubung dengan cara ini.",
  "error.connector.passwordManagerNoSignIn": "Tidak ada halaman masuk yang terbuka. Hubungkan kembali.",
  "error.connector.protonPassFailed": "Gagal menghubungkan Proton Pass. Hubungkan kembali.",
  "error.connector.protonPassCliInstallFailed":
    "Gagal menginstal CLI Proton Pass. Periksa koneksi jaringan, lalu hubungkan kembali.",
  "error.connector.protonPassPlan":
    "Paket Proton Anda tidak mengizinkan CLI Proton Pass. Ganti paket, lalu hubungkan kembali.",
  "error.connector.protonPassPlanMissing":
    "Paket Proton Anda tidak mencakup CLI Proton Pass. Anda memerlukan paket Proton yang mencakup Pass Plus. Ganti paket, lalu hubungkan kembali.",
  "error.connector.protonPassExpired": "Akses Proton Pass berakhir. Hubungkan kembali.",
  "error.connector.protonPassKeyInvalid": "Masukkan kunci akses Proton Pass yang diawali pst_.",
  "error.connector.protonPassExtraPassword": "Kata sandi tambahan salah. Masukkan lagi.",
  "error.connector.protonPassExtraPasswordNotAsked": "Proton Pass tidak meminta kata sandi tambahan.",
  "error.connector.protonPassFileUnreadable": "File koneksi Proton Pass tidak dapat dibaca.",
  "error.connector.protonPassSignInTimeout": "Proses masuk ke Proton terlalu lama. Hubungkan kembali.",
  "error.connector.protonPassSetupFailed":
    "Gagal membuat brankas Shared with OpenBot atau kunci aksesnya di Proton Pass. Hubungkan kembali.",
} as const satisfies PartialTranslation<typeof source>;
