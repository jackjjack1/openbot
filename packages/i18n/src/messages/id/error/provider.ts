import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/provider";

export const messages = {
  "error.provider.mcpConfig":
    "OpenBot gagal mendaftarkan server MCP di konfigurasi Codex. Pastikan config.toml Codex valid dan dapat ditulisi, lalu mulai ulang OpenBot.",
  "error.provider.computerUseConfig":
    "OpenBot gagal mendaftarkan Kendali Komputer di konfigurasi Codex. Pastikan config.toml Codex valid dan dapat ditulisi, lalu mulai ulang OpenBot. Anda dapat menonaktifkan Kendali Komputer di pengaturan rekan tim untuk melanjutkan tanpa fitur ini.",
  "error.provider.codexSettingsRefused":
    "Codex tidak menerima pengaturannya. Perbaiki masalah di bawah, lalu kirim ulang pesan Anda.\n{detail}",
  "error.provider.codexComputerUseSettingsRefused":
    "Codex tidak menerima pengaturannya. Perbaiki masalah di bawah, lalu kirim ulang pesan Anda.\n{detail}\nAnda dapat menonaktifkan Kendali Komputer di pengaturan rekan tim untuk melanjutkan tanpa fitur ini.",
  "error.provider.codexUnresponsive": "Codex berhenti merespons sehingga OpenBot mengakhiri prosesnya.",
  "error.provider.acpUnresponsive": "{provider} tidak merespons tepat waktu sehingga OpenBot mengakhiri prosesnya.",
  "error.provider.acpSignInLost":
    "Sesi masuk {provider} terputus sehingga OpenBot mengakhiri prosesnya. Kirim ulang pesan Anda.",
  "error.provider.acpRefusedUntilRestart":
    "{provider} menolak pesan sehingga OpenBot mengakhiri prosesnya. Kirim ulang pesan Anda.",
  "error.provider.acpServerLost": "Koneksi {provider} terputus. Kirim ulang pesan Anda.",
  "error.provider.acpServerLostEnded": "Koneksi {provider} terputus sehingga OpenBot mengakhiri prosesnya.",
  "error.provider.acpModelLimited":
    "{provider} tidak dapat menjalankan model ini saat ini. Coba lagi sebentar lagi, atau pilih model lain.",
  "error.provider.acpStopUnfinished":
    "{provider} tidak menyelesaikan giliran yang dihentikan sehingga OpenBot mengakhiri prosesnya.",
  "error.provider.acpSettingsTimedOut": "{provider} tidak merespons tepat waktu. Coba lagi sebentar lagi.",
  "error.provider.acpPlanUsedUp":
    "Menurut {provider}, kuota paket Anda sudah habis. Pilih model lain atau tingkatkan paket {provider} Anda.",
  "error.provider.acpMcpNotLoaded":
    "{provider} tidak memuat alat OpenBot sehingga agen ini tidak dapat menggunakannya atau menghubungi rekan timnya. Kebijakan tim {provider} dapat memblokir server MCP lokal. Minta admin tim mengizinkannya, lalu coba lagi.",
  "error.provider.acpToolsNotLoaded":
    "{provider} memproses pesan ini tanpa alat OpenBot sehingga agen tidak dapat menghubungi rekan tim, menggunakan browser, atau melampirkan file. Coba lagi.",
  "error.provider.acpToolsMissingInChat":
    "{provider} tidak memuat alat OpenBot di obrolan ini sehingga agen tidak dapat menghubungi rekan tim, menggunakan browser, atau melampirkan file di sini. Mulai obrolan baru untuk memuatnya lagi.",
  "error.provider.acpOwnMcpServerFailed":
    "{provider} gagal memulai server MCP {name} sehingga balasan terhenti. Server ini ada di pengaturan {provider} Anda sendiri, bukan di OpenBot. Hapus atau perbaiki server di sana, lalu mulai obrolan baru.",
  "error.provider.endpointsReadOnly":
    "Endpoint tersimpan ditulis oleh versi OpenBot yang lebih baru atau filenya tidak dapat dibaca. Perbarui OpenBot untuk mengubahnya.",
  "error.provider.endpointNoSecureStorage":
    "Komputer ini tidak memiliki penyimpanan aman sehingga kunci API atau header tidak dapat disimpan. Hapus keduanya atau gunakan endpoint yang tidak memerlukan kredensial.",
  "error.provider.endpointDuplicate":
    "Endpoint dengan ID penyedia ini sudah tersimpan. Hapus terlebih dahulu atau gunakan ID lain.",
  "error.provider.endpointNotSaved": "Endpoint ini belum disimpan. Segarkan daftar dan coba lagi.",
  "error.provider.endpointKeyForNewAddress":
    "Alamat ini memiliki host atau port baru. Masukkan kembali kunci API dan header agar data yang tersimpan tidak dikirim ke alamat baru.",
  "error.provider.endpointSecretUnreadable":
    "Komputer ini tidak dapat membaca kunci API dan header yang tersimpan. Masukkan kembali kunci API dan header agar tidak ada yang hilang.",
  "error.provider.discoveryTimeout": "{host} tidak merespons tepat waktu.",
  "error.provider.discoveryUnreachable": "OpenBot gagal terhubung ke {host}.",
  "error.provider.discoveryRedirect": "{host} mengirim pengalihan. Masukkan alamat akhir server.",
  "error.provider.discoveryRefused": "{host} menolak permintaan. Periksa kunci API dan header.",
  "error.provider.discoveryHttp": "{host} merespons dengan HTTP {status}.",
  "error.provider.discoveryTooLarge": "Daftar model dari {host} terlalu besar.",
  "error.provider.discoveryInvalid": "{host} tidak mengirim daftar model yang kompatibel dengan OpenAI.",
  "error.provider.detectionSettingsReadOnly":
    "Pengaturan deteksi ditulis oleh versi OpenBot yang lebih baru atau filenya tidak dapat dibaca. Perbarui OpenBot untuk mengubahnya.",
  "error.provider.detectionEntryInvalid":
    "Alamat harus berupa URL http:// atau https:// tanpa kata sandi. Folder harus berupa jalur absolut.",
  "error.provider.detectionEntriesTooMany": "Terlalu banyak alamat atau folder.",
  "error.provider.credentialFileUnreadable": "File kredensial penyedia tidak dapat dibaca.",
  "error.provider.credentialFileTooLarge": "File kredensial penyedia terlalu besar.",
  "error.provider.environmentNameInvalid":
    "{name} bukan nama variabel yang valid. Gunakan huruf, angka, dan _. Jangan awali dengan angka.",
  "error.provider.environmentNameReserved": "OpenBot menetapkan {name} untuk penyedia ini. Hapus variabel ini.",
  "error.provider.environmentNameDuplicate": "{name} muncul lebih dari sekali dalam daftar.",
  "error.provider.environmentValueTooLong": "Nilai {name} terlalu panjang.",
  "error.provider.environmentTooMany": "Satu penyedia dapat memiliki maksimal {limit} variabel.",
  "error.provider.environmentSecretsTooLarge":
    "Total panjang nilai sensitif melebihi batas. Gunakan nilai yang lebih pendek atau kurangi jumlahnya.",
  "error.provider.archiveSpecialFile": "Arsip runtime berisi tautan atau file khusus.",
  "error.provider.archiveUnsafePath": "Arsip runtime berisi jalur yang tidak aman.",
  "error.provider.runtimeSpecialFile": "Runtime berisi tautan atau file khusus.",
  "error.provider.codexArchivePath": "Arsip Codex memiliki jalur yang tidak sesuai.",
  "error.provider.codexVersionUnexpected": "Versi runtime Codex tidak sesuai.",
  "error.provider.claudeArchivePath": "Arsip Claude memiliki jalur yang tidak sesuai.",
  "error.provider.claudePackageMismatch": "Paket Claude tidak sesuai dengan katalog runtime.",
  "error.provider.claudeChecksum": "Checksum runtime Claude tidak cocok.",
  "error.provider.claudeLicenseChecksum": "Checksum lisensi Claude tidak cocok.",
  "error.provider.opencodeArchivePath": "Arsip OpenCode memiliki jalur yang tidak sesuai.",
  "error.provider.opencodePackageMismatch": "Paket OpenCode tidak sesuai dengan katalog runtime.",
  "error.provider.opencodeChecksum": "Checksum runtime OpenCode tidak cocok.",
  "error.provider.opencodeLicenseChecksum": "Checksum lisensi OpenCode tidak cocok.",
  "error.provider.grokChecksum": "Checksum runtime Grok tidak cocok.",
  "error.provider.grokLicenseChecksum": "Checksum lisensi Grok tidak cocok.",
  "error.provider.grokNoticesChecksum": "Checksum pemberitahuan Grok tidak cocok.",
  "error.provider.bunArchivePath": "Arsip Bun memiliki jalur yang tidak sesuai.",
  "error.provider.bunPackageMismatch": "Paket Bun tidak sesuai dengan katalog runtime.",
  "error.provider.bunChecksum": "Checksum runtime Bun tidak cocok.",
  "error.provider.bunLicenseChecksum": "Checksum lisensi Bun tidak cocok.",
  "error.provider.bunxDamaged": "Program untuk menjalankan pengelola paket Bun hilang atau rusak.",
  "error.provider.releaseSourcesUnreachable":
    "OpenBot gagal menghubungi sumber rilis penyedia. Periksa koneksi dan coba lagi.",
  "error.provider.runtimesUnsupported": "Runtime penyedia tidak tersedia di platform ini.",
  "error.provider.closing": "OpenBot sedang ditutup.",
  "error.provider.removeWhileOn": "Nonaktifkan penyedia sebelum menghapus unduhannya.",
  "error.provider.removeWhileDownloading": "Tunggu hingga unduhan selesai, lalu hapus.",
  "error.provider.removeIncomplete":
    "Ada program yang menggunakan beberapa file CLI ini. Tutup program itu, lalu coba lagi.",
  "error.provider.removeDownloadsFailed": "Gagal menghapus unduhan CLI {providers}.",
  "error.provider.cliOverride": "Hapus pengaturan jalur CLI manual sebelum memperbarui di OpenBot.",
  "error.provider.runtimeUpdateIncomplete": "Pembaruan runtime tidak selesai.",
  "error.provider.downloadHttp": "Unduhan runtime gagal dengan HTTP {status}.",
  "error.provider.downloadNoData": "Unduhan runtime tidak menghasilkan data.",
  "error.provider.downloadStalled":
    "Unduhan terhenti karena tidak ada data yang diterima selama satu menit. Periksa koneksi internet, lalu coba lagi.",
  "error.provider.downloadUnreachable":
    "Salah satu file runtime gagal diunduh. Periksa koneksi internet, lalu coba lagi.",
  "error.provider.downloadSize": "Ukuran unduhan runtime tidak sesuai.",
  "error.provider.downloadIntegrity": "Unduhan runtime gagal dalam pemeriksaan integritas.",
  "error.provider.runtimeReplacing": "Runtime gagal diinstal karena instans lain sedang menggantinya.",
  "error.provider.runtimeFilesInUse":
    "Runtime gagal diinstal karena program lain sedang membuka filenya. Tutup program itu dan coba lagi.",
  "error.provider.runtimeInstallFailed":
    "Unduhan selesai, tetapi OpenBot gagal menginstal file. Antivirus atau program lain mungkin memblokirnya. Coba lagi.",
  "error.provider.runtimeSetupFailed": "OpenBot gagal menyelesaikan penyiapan. Coba lagi.",
  "error.provider.metadataHttp": "Unduhan metadata runtime gagal dengan HTTP {status}.",
  "error.provider.metadataIntegrity": "Metadata runtime gagal dalam pemeriksaan integritas.",
  "error.provider.diskSpace": "Ruang disk yang tersedia tidak cukup untuk penyedia ini.",
  "error.provider.unexpectedVersion": "Runtime penyedia mengembalikan versi yang tidak sesuai.",
  "error.provider.metadataNoData": "Unduhan metadata runtime tidak menghasilkan data.",
  "error.provider.metadataTooLarge": "Metadata runtime terlalu besar.",
  "error.provider.requestFailed": "OpenBot gagal mengunduh {url}. {reason}",
  "error.provider.installRecordMismatch": "Catatan instalasi runtime tidak cocok.",
  "error.provider.runtimeChecksum": "Checksum runtime penyedia tidak cocok.",
  "error.provider.codexReleaseShape": "Struktur rilis Codex tidak sesuai.",
  "error.provider.codexReleaseNoDownload":
    "Rilis Codex tidak memiliki unduhan yang dapat diverifikasi untuk komputer ini.",
  "error.provider.claudeReleaseShape": "Struktur rilis Claude tidak sesuai.",
  "error.provider.grokReleaseVersion": "Versi rilis Grok tidak sesuai.",
  "error.provider.blockedListShape": "Struktur daftar versi yang diblokir tidak sesuai.",
  "error.provider.releaseNoDownload": "Rilis {name} tidak memiliki unduhan yang dapat diverifikasi.",
  "error.provider.releaseSizeUnknown": "Ukuran unduhan rilis tidak diketahui.",
  "error.provider.releaseMetadataNotObject": "Metadata rilis bukan objek JSON.",
  "error.provider.releaseCheckHttp": "Pemeriksaan rilis gagal dengan HTTP {status}.",
  "error.provider.releaseMetadataTooLarge": "Metadata rilis terlalu besar.",
  "error.provider.idInvalid": "ID penyedia hanya boleh berisi huruf kecil, angka, `-`, atau `_`.",
  "error.provider.baseUrlInvalid": "URL dasar bukan URL yang valid.",
  "error.provider.baseUrlProtocol": "URL dasar harus diawali http:// atau https://.",
  "error.provider.baseUrlCredentials":
    "URL dasar tidak boleh berisi nama pengguna atau kata sandi. Masukkan kredensial di header.",
  "error.provider.modelsRequired": "Diperlukan setidaknya satu model.",
  "error.provider.modelsTooMany": "Terlalu banyak model.",
  "error.provider.modelIdCharacter": "ID model berisi karakter yang tidak dapat digunakan.",
  "error.provider.modelIdDuplicate": "Dua model memiliki ID yang sama.",
  "error.provider.contextWindowInvalid":
    "Ukuran jendela konteks model harus berupa bilangan bulat dari {min} hingga {max} token.",
  "error.provider.maxOutputInvalid": "Batas keluaran model harus berupa bilangan bulat dari {min} hingga {max} token.",
  "error.provider.maxOutputAboveWindow": "Batas keluaran model harus lebih kecil dari jendela konteksnya.",
  "error.provider.reasoningEffortsInvalid": "Tingkat upaya penalaran model tidak valid.",
  "error.provider.inputsInvalid": "Jenis masukan model tidak valid.",
  "error.provider.headersTooMany": "Terlalu banyak header.",
  "error.provider.headerNameCharacter": "Nama header berisi karakter yang tidak diizinkan HTTP.",
  "error.provider.headerNameTooLong": "Nama header terlalu panjang.",
  "error.provider.headerNameDuplicate": "Dua header memiliki nama yang sama.",
  "error.provider.headerValueInvalid": "Nilai header tidak ada atau terlalu panjang.",
  "error.provider.headerValueMissing": "Header {name} memerlukan nilai.",
  "error.provider.apiKeyTooLong": "Kunci API terlalu panjang.",
  "error.provider.localOnly": "Penyedia hanya dapat diubah di komputer yang menjalankan agen.",
  "error.provider.keyRequired": "Masukkan kunci penyedia.",
  "error.provider.keyTooLong": "Kunci penyedia terlalu panjang.",
  "error.provider.keyInvalidCharacters": "Kunci penyedia berisi spasi atau karakter yang tidak diizinkan dalam kunci.",
  "error.provider.noModel": "Penyedia yang dipilih tidak memiliki model yang tersedia.",
  "error.provider.noModelNamed": "Tidak ada model yang tersedia di {provider}.",
  "error.provider.acpModelsNotLoaded": "{provider} gagal memuat modelnya. Kirim ulang pesan Anda.",
  "error.provider.acpNoModels":
    "CLI ACP tidak mencantumkan model ACP apa pun. OpenBot tidak akan menebak model cadangan.",
  "error.provider.endpointRemoveBusy":
    "Tunggu hingga giliran aktif dan antrean selesai sebelum menghapus endpoint ini.",
  "error.provider.codexOutdated":
    "Versi CLI Codex {version} terlalu lama. OpenBot memerlukan versi 0.156.0 atau yang lebih baru.",
  "error.provider.codexNotStarted": "CLI Codex ditemukan tetapi gagal dimulai.",
  "error.provider.codexNotStartedHint":
    "CLI Codex ditemukan tetapi gagal dimulai. Jalankan `codex --version` di terminal baru.",
  "error.provider.codexManagedNotStarted": "ChatGPT sudah diunduh tetapi gagal dimulai. Unduh lagi di OpenBot.",
  "error.provider.codexMissing": "ChatGPT belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.claudeOutdated":
    "Versi Claude Code {version} terlalu lama. OpenBot memerlukan versi 2.1.232 atau yang lebih baru.",
  "error.provider.claudeNotStarted": "CLI Claude ditemukan tetapi gagal dimulai.",
  "error.provider.claudeNotStartedHint":
    "CLI Claude ditemukan tetapi gagal dimulai. Jalankan `claude --version` di terminal baru.",
  "error.provider.claudeManagedNotStarted": "Claude sudah diunduh tetapi gagal dimulai. Unduh lagi di OpenBot.",
  "error.provider.claudeMissing": "Claude belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.grokOutdated":
    "Versi CLI Grok {version} terlalu lama. OpenBot memerlukan versi 1.0.5 atau yang lebih baru.",
  "error.provider.grokNotStarted": "CLI Grok ditemukan tetapi gagal dimulai.",
  "error.provider.grokNotStartedHint":
    "CLI Grok ditemukan tetapi gagal dimulai. Jalankan `grok --version` di terminal baru.",
  "error.provider.grokMissing": "Grok belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.opencodeNotStarted": "OpenCode gagal dimulai. Jalankan `opencode --version` di terminal.",
  "error.provider.opencodeMissing": "OpenCode belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.codexVersionUnreadable": "Gagal membaca versi CLI Codex.",
  "error.provider.claudeVersionUnreadable": "Gagal membaca versi CLI Claude.",
  "error.provider.grokVersionUnreadable": "Gagal membaca versi CLI Grok.",
  "error.provider.opencodeVersionUnreadable": "Gagal membaca versi CLI OpenCode.",
  "error.provider.bunVersionUnreadable": "Gagal membaca versi runtime Bun.",
  "error.provider.connectBeforeProfile": "Hubungkan penyedia yang dipilih sebelum membuat profil.",
  "error.provider.cliNotReady": "CLI {provider} belum siap atau belum masuk.",
  "error.provider.cliTimedOut":
    "{provider} tidak merespons tepat waktu. Komputer mungkin sibuk. OpenBot akan mencoba lagi.",
  "error.provider.cliTimedOutRefresh":
    "{provider} tidak merespons tepat waktu. Komputer mungkin sibuk. Segarkan daftar penyedia untuk mencoba lagi.",
  "error.provider.stoppedBeforeStart": "{provider} berhenti sebelum pesan ini mulai diproses. Kirim ulang pesan.",
  "error.provider.sessionStartTimedOut":
    "{provider} tidak membuka obrolan baru tepat waktu sehingga pesan ini belum diproses. Di komputer yang menjalankan OpenBot, buka Penyedia, pilih {provider}, lalu klik Mulai ulang. Setelah itu, coba lagi.",
  "error.provider.sessionResumeTimedOut":
    "{provider} tidak membuka obrolan ini tepat waktu sehingga pesan ini belum diproses. Di komputer yang menjalankan OpenBot, buka Penyedia, pilih {provider}, lalu klik Mulai ulang. Setelah itu, coba lagi.",
  "error.provider.acpSessionOpenTimedOut":
    "{provider} tidak membuka obrolan ini tepat waktu sehingga pesan ini belum diproses. Kirim ulang pesan.",
  "error.provider.serviceUnreachable":
    "{provider} tidak dapat terhubung ke layanannya. Periksa koneksi internet Anda. OpenBot akan mencoba lagi.",
  "error.provider.serviceUnreachableRefresh":
    "{provider} tidak dapat terhubung ke layanannya. Periksa koneksi internet Anda, lalu segarkan daftar penyedia.",
  "error.provider.serviceUnreachableTryAgain":
    "{provider} tidak dapat terhubung ke layanannya. Periksa koneksi internet Anda, lalu coba lagi.",
  "error.provider.acpStartTimedOut": "{provider} belum selesai dimulai dalam {seconds} detik. Komputer mungkin sibuk.",
  "error.provider.acpModelsTimedOut":
    "{provider} tidak menampilkan daftar model dalam {seconds} detik. Komputer mungkin sibuk.",
  "error.provider.startStopped":
    "{provider} gagal dimulai beberapa kali berturut-turut sehingga OpenBot berhenti mencoba. Segarkan daftar penyedia untuk mencoba lagi.",
  "error.provider.startPaused":
    "{provider} gagal dimulai beberapa kali berturut-turut. OpenBot akan mencoba lagi pada pesan atau rutinitas berikutnya. Untuk mencoba sekarang, segarkan daftar penyedia.",
  "error.provider.tempDiskSpace":
    "{provider} memerlukan setidaknya 1 GB ruang disk kosong untuk memulai. Kosongkan ruang, lalu segarkan daftar penyedia.",
  "error.provider.noCodeSignIn": "Anda tidak dapat masuk ke {provider} dengan kode.",
  "error.provider.codeLoginNoLink": "Penyedia tidak menampilkan tautan masuk. Coba lagi.",
  "error.provider.hostSignInEnded": "{provider} gagal menyelesaikan proses masuk. Coba lagi.",
  "error.provider.codeLoginNotWaiting": "Tidak ada proses masuk yang menunggu kode. Mulai lagi proses masuk.",
  "error.provider.codeLoginBadCode": "Tempelkan kode yang ditampilkan halaman masuk.",
  "error.provider.codeLoginRefused": "Penyedia tidak menerima kode. Mulai lagi proses masuk.",
  "error.provider.codeLoginNotFinished": "Proses masuk tidak selesai. Mulai lagi proses masuk.",
  "error.provider.codeLoginUnsupported":
    "Server ini tidak dapat menggunakan kode yang ditempel untuk masuk. Masuk melalui browser di komputer server.",
  "error.provider.claudeLoginNotSaved":
    "Claude gagal menyimpan data masuk di Mac. Mulai ulang Mac yang menjalankan OpenBot, lalu hubungkan kembali Claude.",
  "error.provider.cliBusyRetry": "CLI {provider} sedang memproses giliran. Tunggu hingga selesai, lalu coba lagi.",
  "error.provider.cliSigningIn":
    "CLI {provider} sedang dalam proses masuk. Selesaikan atau batalkan proses masuk, lalu perbarui.",
  "error.provider.cliSelectFailed": "OpenBot gagal memilih CLI terkelola yang terinstal.",
  "error.provider.noAuthenticatedAccount": "{provider} tidak memberikan akun yang terautentikasi.",
  "error.provider.codexModelProvider":
    "Codex di komputer ini menggunakan penyedia model lain yang tidak menggunakan akun ChatGPT atau kunci API OpenAI. Agen ChatGPT kini dapat menggunakan penyedia itu. Untuk menggunakan akun ChatGPT Anda, kembalikan pengaturan penyedia model Codex ke OpenAI.",
  "error.provider.signInExpired": "Sesi masuk {provider} Anda kedaluwarsa. Masuk lagi untuk melanjutkan.",
  "error.provider.claudeFolderUnavailable":
    "Claude tidak dapat memperbarui sesi masuknya karena foldernya {path} tidak tersedia. Hubungkan drive yang berisi folder ini, atau ganti nama tautannya agar Claude dapat membuat folder baru. Lalu coba lagi.",
  "error.provider.claudeFolderReadOnly":
    "Claude tidak dapat memperbarui sesi masuknya karena tidak dapat menulis ke foldernya {path}. Beri akun pengguna Anda akses tulis ke folder ini, lalu kirim pesan Anda lagi.",
  "error.provider.cliActivateFailed": "OpenBot gagal mengaktifkan CLI terkelola.",
  "error.provider.noMainlandChinaSignIn": "{provider} tidak menyediakan metode masuk untuk Tiongkok daratan.",
  "error.provider.cliNewVersionNotStarted": "Versi baru gagal dimulai.",
  "error.provider.cliBusyReconnect":
    "CLI {provider} sedang memproses giliran. Tunggu hingga selesai, lalu hubungkan kembali.",
  "error.provider.cliBusySignOut":
    "CLI {provider} sedang memproses giliran. Tunggu hingga selesai, lalu putuskan koneksi.",
  "error.provider.opencodeCredentialsRejected":
    "Penyedia model menolak kunci API. Perbaiki kunci OpenCode di Pengaturan atau kunci penyedia dengan `opencode auth login`. Lalu coba lagi atau pilih model lain.\n{detail}",
  "error.provider.opencodeAuthRequired":
    "OpenCode belum memiliki data masuk untuk penyedia model “{provider}”. Pilih model berlabel Gratis atau hubungkan penyedia. Tempelkan kunci OpenCode Go di pengaturan OpenCode atau jalankan `opencode auth login` di terminal. Lalu coba lagi.",
  "error.provider.opencodeAuthRequiredUnknown":
    "OpenCode belum memiliki data masuk untuk penyedia model ini. Pilih model berlabel Gratis atau hubungkan penyedia. Tempelkan kunci OpenCode Go di pengaturan OpenCode atau jalankan `opencode auth login` di terminal. Lalu coba lagi.",
  "error.provider.opencodeProviderRefused":
    "Penyedia model “{provider}” menolak permintaan. OpenCode memiliki kunci untuk penyedia ini sehingga penyebabnya mungkin jaringan Anda. Beberapa penyedia memblokir VPN, proksi, atau negara tertentu. Nonaktifkan VPN atau gunakan jaringan lain, lalu coba lagi. Jika kesalahan berlanjut, kunci mungkin salah. Jalankan `opencode auth login` di terminal dan masukkan kembali kunci.",
  "error.provider.opencodeProviderKeyRefused":
    "Penyedia model “{provider}” menolak kunci API yang disimpan OpenCode untuknya. Jalankan `opencode auth login` di terminal dan masukkan kunci yang benar untuk penyedia ini. Lalu coba lagi.",
  "error.provider.opencodeFreeModelRefused":
    "OpenCode menolak model gratis ini. Beberapa model gratis tidak tersedia di semua negara. Pilih model lain berlabel Gratis atau tempelkan kunci OpenCode Go di pengaturan OpenCode dan pilih model OpenCode Go.",
  "error.provider.customEndpointKeyRefused":
    "Endpoint “{provider}” menolak kunci API atau headernya. Masukkan kembali di Pengaturan server → Penyedia, lalu coba lagi.",
  "error.provider.customEndpointAccessRefused":
    "Endpoint “{provider}” menolak permintaan. Kunci API atau headernya mungkin salah, atau akunnya tidak dapat menggunakan model ini. Periksa di Pengaturan server → Penyedia atau pilih model lain. Lalu coba lagi.",
  "error.provider.customEndpointRefusalReason":
    "Endpoint “{provider}” menolak permintaan. Coba lagi nanti, periksa di Pengaturan server → Penyedia, atau pilih model lain. Alasan:\n{detail}",
  "error.provider.customEndpointKeyMissing":
    "Endpoint “{provider}” memerlukan kunci API. Tambahkan kunci di Pengaturan server → Penyedia, lalu coba lagi.",
  "error.provider.customEndpointEffortRefused":
    "Endpoint “{provider}” menolak tingkat upaya penalaran model ini. Di Pengaturan server → Penyedia, edit “{provider}”. Di bagian Tingkat upaya, sisakan hanya tingkat yang diterima model ini atau pilih Tanpa penalaran. Lalu coba lagi.",
  "error.provider.customEndpointNotFound":
    "OpenBot tidak dapat menemukan {host}, alamat endpoint “{provider}”. Periksa URL dasar di Pengaturan server → Penyedia. Jika alamatnya benar, periksa koneksi jaringan komputer yang menjalankan OpenBot. Lalu coba lagi.\n{detail}",
  "error.provider.customEndpointRefused":
    "Endpoint “{provider}” di {host} tidak menerima koneksi atau menutupnya. Pastikan servernya berjalan dan firewall atau proksi tidak memblokirnya. Lalu coba lagi.\n{detail}",
  "error.provider.customEndpointCertificate":
    "Sertifikat keamanan endpoint “{provider}” di {host} tidak dipercaya oleh komputer yang menjalankan OpenBot. Di Pengaturan server → Penyedia, gunakan alamat dengan sertifikat tepercaya atau tambahkan sertifikat ke komputer itu. Lalu coba lagi.\n{detail}",
  "error.provider.customEndpointUnreachable":
    "OpenBot gagal terhubung ke endpoint “{provider}” di {host}. Periksa URL dasar di Pengaturan server → Penyedia dan koneksi jaringan komputer yang menjalankan OpenBot. Lalu coba lagi.\n{detail}",
  "error.provider.opencodeKeyExpired":
    "Kunci API OpenCode Anda kedaluwarsa. Buat kunci baru di OpenCode Console, tempelkan di pengaturan OpenCode, lalu coba lagi.",
  "error.provider.opencodeKeyRefused":
    "OpenCode Go menolak kunci API yang tersimpan. Kunci mungkin kedaluwarsa. Buat kunci baru di OpenCode Console, tempelkan di pengaturan OpenCode, lalu coba lagi.",
  "error.provider.opencodeOwnGoKeyRefused":
    "OpenCode tidak menggunakan kunci yang Anda simpan di OpenBot. OpenCode menggunakan kunci OpenCode Go lain yang disimpannya sendiri dan OpenCode Go menolak kunci itu. Untuk menghapusnya, jalankan `opencode auth logout opencode-go` di terminal pada komputer yang menjalankan agen dan pilih kuncinya. Lalu coba lagi.",
  "error.provider.opencodeGoRequestRefused":
    "OpenCode Go menolak permintaan. Kunci API baru tidak akan mengatasinya. Paket OpenCode Go Anda mungkin tidak aktif atau OpenCode Go memblokir jaringan Anda. Beberapa layanan memblokir VPN, proksi, atau negara tertentu. Pastikan paket Anda aktif di OpenCode Console atau nonaktifkan VPN, lalu coba lagi. Anda juga dapat memilih model lain.",
  "error.provider.opencodeServiceFailure":
    "OpenCode gagal menyelesaikan giliran ini karena layanan lokalnya bermasalah. Coba lagi. Jika kesalahan berlanjut, hubungkan kembali OpenCode di Pengaturan.",
  "error.provider.opencodeStorageFailure":
    "OpenCode gagal menyimpan giliran ini di penyimpanannya sendiri sehingga giliran terhenti. Kirim ulang pesan Anda. Jika ini sering terjadi, kurangi jumlah agen OpenCode yang bekerja bersamaan dan pastikan ada ruang disk kosong.",
  "error.provider.opencodeEventTooLarge":
    "OpenCode berhenti karena agen membuka file yang terlalu besar. Akibatnya, pekerjaan semua agen OpenCode terhenti bersamaan. Kirim ulang pesan Anda. Minta agen Anda untuk tidak membuka file yang ukurannya melebihi sekitar 7 MB.",
  "error.provider.opencodeStillStarting": "OpenCode tidak selesai dimuat tepat waktu. OpenBot akan mencoba lagi.",
  "error.provider.opencodeLocalServiceBlocked":
    "OpenCode tidak dapat terhubung ke layanan lokalnya sendiri di komputer yang menjalankannya. Firewall, aplikasi keamanan, atau aplikasi proksi atau VPN dapat memblokirnya. Izinkan OpenCode di aplikasi tersebut, lalu coba lagi.",
  "error.provider.opencodeRateLimited":
    "Penyedia model menolak permintaan karena batas laju permintaan tercapai. Tunggu beberapa menit atau pilih model lain, lalu coba lagi.\n{detail}",
  "error.provider.opencodeBilling":
    "Penyedia model menolak permintaan karena masalah tagihan akun. Menunggu tidak akan mengatasinya. Tambahkan metode pembayaran atau dana ke akun penyedia, atau pilih model lain.\n{detail}",
  "error.provider.opencodeInvalidUpload":
    "Penyedia model OpenCode melaporkan permintaan unggahan yang tidak valid. Pilih model lain dan lanjutkan. Periksa rutinitas yang tersimpan sebelum membuatnya kembali.\n{detail}",
  "error.provider.opencodeUnreadableContent":
    "Model ini tidak dapat membaca file atau gambar di obrolan ini. OpenBot memulai sesi OpenCode baru dengan riwayat obrolan. Kirim ulang pesan tanpa file atau pilih model yang dapat membaca file. Jika Anda menambahkan model ini ke penyedia khusus, hapus centang Gambar di bagian Input pada pengaturannya.",
  "error.provider.opencodeOutOfMemory":
    "Server model kehabisan memori untuk obrolan ini. Mulai obrolan baru atau muat model dengan konteks lebih pendek dan masukkan ukuran jendela yang sama di pengaturan penyedianya di OpenBot.",
  "error.provider.opencodeContextTooSmall":
    "Obrolan ini melebihi kapasitas jendela konteks model. Di Ollama atau LM Studio, muat model dengan konteks lebih panjang dan masukkan ukuran jendela yang sama di pengaturan penyedianya di OpenBot. Anda juga dapat memilih model lebih besar.",
  "error.provider.opencodeTokensPerMinuteTooSmall":
    "Paket penyedia model hanya menerima {limit} token per menit. Pesan ini memerlukan {requested} token karena juga memuat instruksi dan alat agen. Menunggu atau mempersingkat pesan tidak akan membantu. Pilih model lain atau paket yang lebih besar di akun penyedia.",
  "error.provider.opencodeFreeLimit":
    "Model gratis OpenCode telah mencapai batas penggunaan. Semua model gratis berbagi batas ini. Untuk melanjutkan, tempelkan kunci OpenCode Go di pengaturan OpenCode atau pilih model dari penyedia lain.",
  "error.provider.opencodeProviderFailed":
    "Terjadi kegagalan di pihak penyedia model. Penyebabnya bukan koneksi Anda. Coba lagi nanti atau pilih model lain.\n{detail}",
  "error.provider.opencodeModelUnavailable":
    "Model ini tidak tersedia untuk Anda. Pilih model lain untuk agen ini.\n{detail}",
  "error.provider.opencodeIncompleteReply":
    "Balasan model terpotong atau tidak valid. Kirim ulang pesan Anda atau pilih model lain.\n{detail}",
  "error.provider.opencodeOutputLimit":
    "Balasan model tiga kali melebihi batas keluaran sehingga giliran terhenti. Pilih tingkat upaya lebih rendah atau model lain, lalu kirim ulang pesan Anda.",
  "error.provider.opencodeOutputLimitEndpoint":
    "Balasan model tiga kali melebihi batas keluaran sehingga giliran terhenti. Di Pengaturan, buka Penyedia khusus, klik Edit pada endpoint ini, lalu naikkan Output maksimum model ini. Anda juga dapat memilih tingkat upaya lebih rendah atau model lain.",
  "error.provider.opencodeContextFull":
    "Obrolan ini memenuhi jendela konteks model, sehingga model tidak punya ruang untuk menjawab. Padatkan konteks atau mulai obrolan baru, lalu kirim ulang pesan Anda.",
  "error.provider.opencodeReasoningOverlap":
    "OpenCode gagal membaca penalaran model ini pada tingkat upaya ini. Pilih tingkat upaya lebih rendah atau model lain, lalu kirim ulang pesan Anda.",
  "error.provider.opencodeModelNotServed":
    "Penyedia model saat ini tidak menawarkan model ini untuk akun Anda. Pilih model lain, lalu kirim ulang pesan Anda.",
  "error.provider.opencodeToolFormatRefused":
    "Model ini tidak dapat membaca format masukan alat dari salah satu aplikasi Anda sehingga agen ini tidak menjawab. Pilih model lain, atau nonaktifkan aplikasi satu per satu di Marketplace > Aplikasi, lalu kirim ulang pesan Anda. Alat itu juga dapat berasal dari server MCP di pengaturan OpenCode Anda sendiri.",
  "error.provider.opencodeSafetyBlocked":
    "Penyedia model memblokir pesan ini karena aturan keamanannya. Kirim ulang permintaan dengan kata-kata lain. Jika pesan berikutnya juga diblokir, mulai obrolan baru atau pilih model lain.",
  "error.provider.opencodeNetwork":
    "OpenCode gagal terhubung ke penyedia model. Periksa koneksi jaringan komputer yang menjalankan OpenBot, lalu coba lagi.\n{detail}",
  "error.provider.codexStateBusy":
    "ChatGPT masih menyiapkan riwayat lokalnya setelah sebelumnya dimulai. Tunggu beberapa menit, lalu coba lagi.",
  "error.provider.codexWorkspaceMissing":
    "{provider} tidak menerima ruang kerja yang Anda pilih. Masuk lagi dan pilih akun pribadi atau ruang kerja lain.",
  "error.provider.codexThreadInUse":
    "Obrolan ini terbuka di aplikasi Codex lain, seperti aplikasi desktop Codex, CLI Codex, atau ekstensi IDE. Hanya satu aplikasi yang dapat menulis ke obrolan Codex pada saat yang sama. Tutup obrolan di aplikasi itu, lalu kirim ulang pesan Anda.",
  "error.provider.realtimeLimitZero":
    "Linux menghentikan penyedia karena sistem Anda menetapkan batas CPU waktu nyata OpenBot sebesar 0. Instal dan mulai rtkit (`rtkit-daemon`), jalankan `systemctl --user restart xdg-desktop-portal`, lalu mulai ulang OpenBot. Memulai ulang xdg-desktop-portal saja tidak akan membantu jika rtkit belum terinstal.",
  "error.provider.cpuUnsupported": "Prosesor komputer ini tidak dapat menjalankan penyedia ini. Gunakan penyedia lain.",
  "error.provider.largeMemoryPages":
    "Penyedia ini tidak dapat berjalan di kernel Linux ini karena kernel menggunakan halaman memori lebih besar dari 4 KiB, seperti pada Raspberry Pi 5 atau Asahi Linux. Gunakan kernel dengan halaman 4 KiB atau penyedia lain.",
  "error.provider.ipv6Missing":
    "Penyedia ini memerlukan IPv6, tetapi IPv6 nonaktif di komputer ini. Aktifkan IPv6, lalu coba lagi. Di WSL, hapus ipv6.disable=1 dari .wslconfig dan jalankan wsl --shutdown.",
  "error.provider.windowsBlocked":
    "Pengaturan keamanan Windows seperti Smart App Control mencegah penyedia ini dimulai. Gunakan penyedia lain.",
  "error.provider.windowsBlockedUpdate":
    "Windows atau program keamanan di komputer ini, seperti Smart App Control atau program antivirus, memblokir sebuah file dari versi baru {provider}. OpenBot tetap menggunakan versi saat ini.",
  "error.provider.opencodeDatabaseNewer":
    "OpenCode gagal membuka database karena telah diubah oleh versi OpenCode yang lebih baru. Perbarui OpenCode ke versi 2 atau yang lebih baru, lalu coba lagi.",
  "error.provider.grokDefaultModelNotAllowed":
    "Grok gagal dimulai karena pengaturan allowed_models dalam konfigurasinya tidak mencakup model bawaan. Tambahkan model bawaan ke allowed_models atau hapus allowed_models, lalu coba lagi.",
  "error.provider.opencodeNoAnswer":
    "Model OpenCode mengakhiri giliran tanpa jawaban. Coba lagi atau pilih model lain.",
  "error.provider.opencodeReasoningWithoutAnswer":
    "Model OpenCode mengakhiri giliran setelah menalar tanpa memberikan jawaban. Coba lagi atau pilih model lain.",
  "error.provider.opencodeToolCallsAsText":
    "Model OpenCode menuliskan tindakannya sebagai teks tanpa menjalankannya. Coba lagi atau pilih model lain.",
  "error.provider.acpNoAnswer":
    "{provider} mengakhiri giliran tanpa jawaban. Kirim ulang pesan atau mulai obrolan baru.",
  "error.provider.teammateResultsNoAnswer":
    "{provider} menerima hasil dari rekan timnya, lalu mengakhiri giliran tanpa jawaban. Minta agen melanjutkan.",
  "error.provider.noAnswerAfterSteps":
    "{provider} menjalankan beberapa langkah, lalu mengakhiri giliran tanpa jawaban. Tanyakan kepada agen apa yang telah dilakukannya sebelum mengirim ulang permintaan yang sama.",
  "error.provider.stepsWithoutAnswer":
    "{provider} menjalankan beberapa langkah tetapi tidak menjawab. Tanyakan kepada agen apa yang telah dilakukannya sebelum mencoba lagi.",
  "error.provider.routineNoReport":
    "{provider} menjalankan beberapa langkah tetapi tidak mengirim laporan. Buka pelaksanaan untuk melihat tindakan agen sebelum menjalankan rutinitas lagi.",
  "error.provider.acpRefusedNoReason": "{provider} berhenti tanpa jawaban. Kirim ulang pesan.",
  "error.provider.channelNoAnswer":
    "{provider} mengakhiri giliran tanpa jawaban. Di saluran, klik Lanjutkan untuk menjalankan tugas lagi atau Alihkan untuk memberikannya kepada anggota lain.",
  "error.provider.channelStepsWithoutAnswer":
    "{provider} menjalankan beberapa langkah tetapi tidak menjawab. Lanjutkan dapat mengulangi langkah-langkah ini.",
  "error.provider.acpProcessStopped": "{provider} berhenti sebelum menjawab. Kirim ulang pesan.",
  "error.provider.acpProcessStoppedWithOutput":
    "{provider} berhenti sebelum menjawab. Kirim ulang pesan. Pesan penyedia: {detail}",
  "error.provider.lowMemoryStopped":
    "{provider} berhenti saat memori server ini hampir habis. Kurangi jumlah agen yang bekerja bersamaan, lalu kirim ulang pesan.",
  "error.provider.lowMemoryStoppedHosted":
    "{provider} berhenti saat memori server ini hampir habis. Kurangi jumlah agen yang bekerja bersamaan, lalu kirim ulang pesan. Paket yang lebih besar menyediakan lebih banyak memori untuk server.",
  "error.provider.chatgptPageFailed": "OpenBot gagal membuka halaman koneksi ChatGPT.",
  "error.provider.noneReady": "Belum ada penyedia agen yang siap.",
  "error.provider.claudeTurnActive": "Tunggu hingga giliran aktif Claude selesai sebelum menyegarkan konteksnya.",
  "error.provider.codexLoginRequired":
    "Codex mengharuskan Anda masuk dengan akun berlangganan ChatGPT. Jalankan `codex login`.",
  "error.provider.cliUpdateFailed": "OpenBot gagal memperbarui CLI {provider}. {reason}",
  "error.provider.tryAgain": "Coba lagi.",
  "error.provider.noAgentProcess": "Tidak ada proses {provider} yang berjalan untuk agen ini.",
  "error.provider.stoppedBeforeAgentProcess": "{provider} berhenti sebelum proses agen dimulai.",
  "error.provider.archiveUnreadable": "Arsip runtime tidak dapat dibaca atau menggunakan format yang tidak didukung.",
  "error.provider.antigravityMissing": "Gemini belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.antigravityNotStarted": "Server Gemini ditemukan, tetapi versinya tidak dapat dibaca.",
  "error.provider.antigravityOverrideInvalid":
    "Server Gemini di OPENBOT_ANTIGRAVITY_PATH tidak ada atau tidak dapat dijalankan. Perbaiki jalurnya atau hapus variabel tersebut, lalu mulai ulang OpenBot.",
  "error.provider.antigravityVersionUnreadable": "Gagal membaca versi server Gemini.",
  "error.provider.antigravitySignIn": "Masuk dengan Google untuk menggunakan Gemini.",
  "error.provider.antigravityModelAtCapacity":
    "Saat ini Google tidak memiliki kapasitas tersisa untuk model Gemini ini. Penyebabnya bukan kuota paket Anda. Coba lagi dalam beberapa menit atau pilih model lain.\n{detail}",
  "error.provider.antigravityRateLimited":
    "Gemini menolak permintaan karena batas laju permintaan atau kuota paket tercapai. Tunggu beberapa menit atau pilih model lain, lalu coba lagi.\n{detail}",
  "error.provider.antigravityQuotaReached":
    "Menurut Google, batas penggunaan Gemini telah tercapai. Batas ini mungkin hanya berlaku untuk satu model sehingga halaman penggunaan paket masih dapat menampilkan sisa kuota. Pilih model Gemini lain atau tunggu hingga batas direset.\n{detail}",
  "error.provider.antigravityQuotaLocked":
    "Google menghentikan sekelompok model dalam paket Anda hingga batas direset. Model Gemini lain mungkin menggunakan batas yang sama. Tunggu hingga batas direset atau pilih model dari penyedia lain.\n{detail}",
  "error.provider.antigravityModelUnavailable":
    "Gemini belum dapat menggunakan model ini. Pilih model lain, lalu coba lagi.\n{detail}",
  "error.provider.antigravityServiceFailure":
    "Layanan Gemini dari Google gagal menyelesaikan permintaan. Coba lagi dalam beberapa menit.\n{detail}",
  "error.provider.antigravitySignInRefused":
    "Google tidak menerima data masuk Gemini untuk permintaan ini. Kirim ulang pesan Anda. Jika kesalahan berlanjut, hubungkan kembali Gemini di Pengaturan.\n{detail}",
  "error.provider.antigravityToolFormatRefused":
    "Gemini tidak dapat membaca format masukan alat dari salah satu aplikasi Anda sehingga agen ini tidak menjawab. Di Marketplace > Aplikasi, nonaktifkan aplikasi satu per satu dan kirim ulang pesan Anda, atau pilih model dari penyedia lain.",
  "error.provider.antigravityRequestRejected":
    "Gemini menolak permintaan ini. Pilih model lain, lalu kirim ulang pesan Anda. Jika gagal lagi, mulai obrolan baru.\n{detail}",
  "error.provider.antigravityNetwork": "Koneksi Gemini terputus. Kirim ulang pesan Anda. ({cause})",
  "error.provider.antigravitySessionRejected":
    "Gemini menolak permintaan ini tanpa memberikan alasan. OpenBot memulai sesi Gemini baru dengan riwayat obrolan. Coba lagi. Jika kesalahan berlanjut, pilih model lain.",
  "error.provider.antigravityHistoryUnreadable":
    "Gemini gagal membaca riwayat tersimpan obrolan ini. OpenBot memulai sesi Gemini baru dengan riwayat obrolan. Kirim ulang pesan Anda.",
  "error.provider.acpTurnStuck":
    "{provider} belum mengakhiri giliran sebelumnya sehingga tidak menerima pesan ini. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Kirim ulang pesan Anda.",
  "error.provider.antigravityLicenseRefused":
    "Menurut Google, akun Anda tidak memiliki lisensi untuk menggunakan model ini. Pilih model lain, lalu kirim ulang pesan Anda.\n{detail}",
  "error.provider.antigravityLocationUnsupported":
    "Google tidak mengizinkan Gemini bekerja dari lokasi jaringan komputer yang menjalankan agen ini. Gunakan Gemini di komputer lain atau pilih penyedia lain untuk agen ini.\n{detail}",
  "error.provider.antigravityTurnStopped":
    "Gemini berhenti karena kesalahan. Kirim ulang pesan Anda. Jika berhenti lagi, pilih model atau penyedia lain.",
  "error.provider.antigravityConnectionLost":
    "Koneksi Gemini ke agennya terputus dan Gemini berhenti. Kirim pesan untuk melanjutkan.",
  "error.provider.grokServiceFailure":
    "Layanan Grok sedang sibuk atau mengalami kesalahan. Coba lagi dalam beberapa menit atau pilih model lain.",
  "error.provider.grokConnectionFailed":
    "Grok tidak dapat terhubung ke layanannya. Periksa koneksi internet, lalu kirim ulang pesan.",
  "error.provider.grokRefused":
    "Model Grok menolak permintaan ini. Ubah permintaan atau pilih model lain untuk agen ini, lalu coba lagi.\n{detail}",
  "error.provider.antigravityRemoteWindowsSignIn":
    "Di host Windows, Gemini membuka halaman Google di host itu sendiri. Hubungkan Gemini di komputer host.",
  "error.provider.cursorArchivePath": "Arsip Cursor berisi file yang tidak sesuai.",
  "error.provider.cursorChecksum": "Checksum runtime Cursor tidak cocok.",
  "error.provider.cursorReleaseShape": "Struktur rilis Cursor tidak sesuai.",
  "error.provider.cursorMissing": "Cursor belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.cursorNotStarted": "Agen Cursor ditemukan, tetapi versinya tidak dapat dibaca.",
  "error.provider.cursorVersionUnreadable": "Gagal membaca versi agen Cursor.",
  "error.provider.cursorSignIn": "Masuk dengan Cursor atau atur CURSOR_API_KEY untuk menggunakan Cursor.",
  "error.provider.cursorSignInUnusable":
    "Cursor gagal terhubung ke servernya dengan data masuk Anda. Periksa koneksi internet, lalu masuk lagi ke Cursor.",
  "error.provider.copilotAccountRefused":
    "GitHub tidak mengizinkan akun ini menggunakan CLI Copilot. Masuk lagi tidak akan membantu. Minta administrator organisasi GitHub Anda mengaktifkan kebijakan CLI Copilot atau periksa paket Copilot Anda.",
  "error.provider.cursorNoModels":
    "Cursor tidak mengirim daftar modelnya. Pilih Hubungkan untuk masuk lagi ke Cursor. Jika pesan ini tetap muncul, pastikan paket Cursor Anda mencakup model.",
  "error.provider.geminiNoModels":
    "Gemini tidak mengirim daftar modelnya. Pilih Hubungkan untuk masuk lagi dengan Google. Jika pesan ini tetap muncul, pastikan akun Google Anda dapat menggunakan Gemini.",
  "error.provider.geminiModelsVerifyAccount":
    "Google harus memverifikasi akun Google ini sebelum Gemini dapat menggunakannya. Masuk ke aplikasi Google Antigravity dengan akun ini dan selesaikan langkah verifikasinya. Lalu pilih Hubungkan.",
  "error.provider.geminiModelsAccountRefused":
    "Google tidak mengizinkan akun Google ini menggunakan Gemini. Masuk lagi dengan akun ini tidak membantu. Pilih Hubungkan dan masuk dengan akun Google lain.",
  "error.provider.clineArchivePath": "Arsip Cline memiliki jalur yang tidak sesuai.",
  "error.provider.clinePackageMismatch": "Paket Cline tidak sesuai dengan katalog runtime.",
  "error.provider.clineChecksum": "Checksum runtime Cline tidak cocok.",
  "error.provider.clineLicenseChecksum": "Checksum lisensi Cline tidak cocok.",
  "error.provider.clineMissing": "Cline belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.clineOutdated":
    "Versi CLI Cline {version} terlalu lama. OpenBot memerlukan versi 3.0.68 atau yang lebih baru.",
  "error.provider.clineNotStarted": "Cline gagal dimulai. Jalankan `cline --version` di terminal.",
  "error.provider.clineVersionUnreadable": "Gagal membaca versi CLI Cline.",
  "error.provider.clineSignIn": "Masuk dengan Cline atau atur CLINE_API_KEY untuk menggunakan Cline.",
  "error.provider.kimiArchivePath": "Arsip Kimi memiliki jalur yang tidak sesuai.",
  "error.provider.kimiChecksum": "Checksum runtime Kimi tidak cocok.",
  "error.provider.kimiLicenseChecksum": "Checksum lisensi Kimi tidak cocok.",
  "error.provider.kimiMissing": "Kimi belum diunduh. Unduh di OpenBot untuk melanjutkan.",
  "error.provider.kimiOutdated":
    "Versi CLI Kimi {version} terlalu lama. OpenBot memerlukan versi 1.52.0 atau yang lebih baru.",
  "error.provider.kimiNotStarted": "Kimi gagal dimulai. Jalankan `kimi --version` di terminal.",
  "error.provider.kimiVersionUnreadable": "Gagal membaca versi CLI Kimi.",
  "error.provider.kimiSignIn": "Masuk dengan Kimi Code untuk menggunakan Kimi.",
  "error.provider.kimiAccessDenied":
    "Kimi menolak akses (HTTP 403). Pastikan paket Anda mencakup Kimi Code dan model yang dipilih.",
  "error.provider.kimiRejectedRequest":
    "Kimi menolak permintaan (HTTP {status}). Periksa model, file, dan aplikasi yang terhubung sebelum mencoba lagi.",
  "error.provider.devinSignIn": "Masuk dengan Devin untuk menggunakan Devin.",
  "error.provider.copilotSignIn":
    "Masuk dengan GitHub atau atur COPILOT_GITHUB_TOKEN untuk menggunakan GitHub Copilot.",
  "error.provider.mistralSignIn": "Masuk dengan Mistral atau atur MISTRAL_API_KEY untuk menggunakan Mistral.",
  "error.provider.hermesMissing": "Hermes Agent belum terinstal. Instal, lalu coba lagi.",
  "error.provider.hermesNotStarted": "Hermes Agent gagal dimulai. Jalankan `hermes --version` di terminal.",
  "error.provider.hermesVersionUnreadable": "Gagal membaca versi Hermes Agent.",
  "error.provider.hermesSignIn":
    "Masuk dengan Nous Portal atau jalankan `hermes setup` di terminal untuk menggunakan Hermes.",
  "error.provider.hermesImageRejected":
    "Model gagal menggunakan gambar di obrolan ini. Kirim gambar yang lebih kecil atau gunakan file lain.",
  "error.provider.hermesRequestInvalid":
    "Model menolak format permintaan Hermes. Mulai obrolan baru atau pilih model lain.",
  "error.provider.hermesTurnFailed":
    "Hermes gagal menyelesaikan giliran ini. Jika balasan di atas menyebutkan alasannya, ikuti petunjuknya. Jika tidak, kirim ulang pesan Anda atau pilih model lain untuk agen ini.",
  "error.provider.hermesProviderFailed":
    "Hermes gagal menyelesaikan giliran ini karena penyedia modelnya mengembalikan kesalahan. Ikuti petunjuk dalam pesan penyedia di bawah atau pilih model lain untuk agen ini, lalu kirim ulang pesan Anda.\n{detail}",
  "error.provider.hermesRefused":
    "Hermes menolak pesan ini sebelum mulai memprosesnya. Kirim ulang pesan. Jika Hermes menolak setiap pesan, mulai ulang OpenBot di komputer yang menjalankan agen ini.",
  "error.provider.hermesConnectionLost":
    "Koneksi Hermes terputus saat memproses pesan ini sehingga Hermes tidak tahu apakah pekerjaan sudah selesai. Periksa apa yang telah dilakukan agen sebelum mengirim ulang pesan.",
  "error.provider.hermesModelSwitchFailed":
    "Hermes gagal beralih ke model itu. Periksa nama model dan penyedia dalam pesan Anda atau pilih model untuk agen ini di pemilih model.",
  "error.provider.copilotThinkingRejected":
    "GitHub Copilot gagal menggunakan model ini karena model tidak menerima pengaturan penalarannya. Pilih model lain untuk agen ini, lalu kirim ulang pesan Anda.",
  "error.provider.copilotAnswerIncomplete":
    "Model berhenti sebelum jawabannya selesai. Kirim ulang pesan Anda atau pilih model lain untuk agen ini.",
  "error.provider.usageLimitReached": "Akun mencapai batas penggunaan.",
  "error.provider.claudeContextFull":
    "Obrolan ini terlalu panjang untuk Claude. OpenBot memulai sesi Claude Code baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.claudeCompactionStopped":
    "Claude berulang kali memadatkan obrolan ini, tetapi tetap terlalu penuh. Pesan berikutnya memulai sesi Claude baru. Agen mungkin melupakan detail, jadi ulangi hal penting. Jika terjadi lagi dan model mendukung, perbesar “Padatkan obrolan saat mencapai” di Pengaturan server → Penyedia.",
  "error.provider.codexContextFull":
    "Obrolan ini terlalu panjang untuk {provider}. OpenBot memulai sesi {provider} baru dengan riwayat obrolan terbaru. Kirim ulang pesan Anda. Jika pesan ini muncul lagi, buka pengaturan agen dan mulai obrolan baru.",
  "error.provider.codexContextRestarted":
    "Obrolan ini terlalu panjang untuk {provider}. OpenBot memulai sesi {provider} baru dengan riwayat obrolan terbaru dan mengirim ulang pesan Anda.",
  "error.provider.claudeApiKeyNoCredit":
    "Saldo kredit kunci API Anthropic terlalu rendah. Paket Claude tidak menanggung biaya permintaan dengan kunci API. Tambahkan kredit di Anthropic Console atau masuk ke Claude di Pengaturan dan pilih akun Claude di menu model agen.",
  "error.provider.claudeAccountNoCredit":
    "Saldo kredit akun Claude Anda terlalu rendah. Beberapa permintaan, seperti mode cepat, menggunakan kredit pemakaian meskipun kuota paket Claude Anda masih tersisa. Tambahkan kredit pemakaian di akun Claude atau pilih model lain di menu model agen.",
  "error.provider.claudeEnvTokenRefused":
    "Claude menolak token masuk di CLAUDE_CODE_OAUTH_TOKEN. Masuk lagi tidak menggantikannya. Hapus atau ganti variabel itu di lingkungan atau pengaturan Claude Code pada komputer yang menjalankan OpenBot, lalu mulai ulang OpenBot.",
  "error.provider.claudeEnvTokenRefusedSetting":
    "Claude menolak token masuk di CLAUDE_CODE_OAUTH_TOKEN, di bagian Lingkungan pada pengaturan Claude. Masuk lagi tidak menggantikannya. Hapus atau ganti variabel itu di sana, lalu kirim pesan Anda lagi.",
  "error.provider.claudeExternalApiKeyRefused":
    "Claude Code menggunakan kunci API Anthropic yang tidak valid sebagai pengganti paket Claude Anda. Hapus kunci dari pengaturan Claude Code atau variabel lingkungan, lalu mulai ulang OpenBot.",
  "error.provider.claudeCustomEndpointBilling":
    "Claude Code mengirim permintaan ke {host}, bukan ke Anthropic. Alamat API ini ditetapkan di pengaturan Claude Code atau variabel lingkungan. {host} menolak permintaan karena saldo akun, bukan karena paket Claude Anda. Tambahkan dana ke akun {host} atau pilih model lain di menu model agen.\n{detail}",
  "error.provider.claudeServiceBlocked":
    "Layanan Claude memblokir permintaan ini. Biasanya ini masalah singkat di pihak Claude, bukan masalah akun Anda. Kirim ulang pesan dalam beberapa menit.",
  "error.provider.foreignReasoning":
    "{provider} tidak menerima penalaran sebelumnya dalam obrolan ini karena penalaran itu diterima oleh akun atau kunci API lain. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.blankHistoryText":
    "Model tidak menerima obrolan ini karena riwayat tersimpannya memuat pesan kosong. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.duplicateToolResult":
    "Model tidak menerima obrolan ini karena riwayat tersimpannya memuat dua hasil untuk satu panggilan alat. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.codexHistoryItemMissing":
    "Codex gagal melanjutkan obrolan ini karena ada item yang hilang dari riwayat tersimpan. OpenBot memulai sesi Codex baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.codexHistoryStepIncomplete":
    "Codex gagal melanjutkan obrolan ini karena ada langkah yang belum lengkap di riwayat tersimpan. Pesan Anda berikutnya masuk ke sesi Codex baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.codexRequestRefused":
    "{provider} menolak permintaan untuk obrolan ini tanpa memberikan alasan. Ini dapat terjadi pada obrolan panjang dengan banyak gambar. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.codexSafetyBlocked":
    "{provider} memblokir pesan ini karena aturan keamanannya: {reason} Agen kini tidak melihat pesan ini sehingga pesan berikutnya tidak terhambat. Kirim ulang permintaan dengan kata-kata lain.",
  "error.provider.codexSafetyBlockedKept":
    "{provider} memblokir pesan ini karena aturan keamanannya: {reason} Jika {provider} juga memblokir pesan berikutnya, mulai obrolan baru.",
  "error.provider.codexChatStopped":
    "{provider} menghentikan obrolan ini sebagai tindakan pencegahan: {reason} Kata-kata lain atau model lain mungkin tidak membantu. Untuk melanjutkan dengan agen yang sama, mulai obrolan baru.",
  "error.provider.codexConversationStopped":
    "{provider} menghentikan percakapan ini sebagai tindakan pencegahan: {reason} Kata-kata lain atau model lain mungkin tidak membantu. Untuk melanjutkan, gunakan utas samping baru, atau mulai percakapan baru di pengaturan saluran.",
  "error.provider.codexLinkedChatStopped":
    "{provider} menghentikan obrolan tertaut ini sebagai tindakan pencegahan: {reason} Kata-kata lain atau model lain mungkin tidak membantu. Untuk melanjutkan di sini, pilih penyedia lain untuk agen.",
  "error.provider.claudeSafetyBlocked":
    "{provider} memblokir pesan ini karena aturan keamanannya. Agen kini tidak melihat pesan ini sehingga pesan berikutnya tidak terhambat. Kirim ulang permintaan dengan kata-kata lain.",
  "error.provider.claudeSafetyBlockedKept":
    "{provider} memblokir pesan ini karena aturan keamanannya. Jika {provider} juga memblokir pesan berikutnya, mulai obrolan baru.",
  "error.provider.claudeSafetyBlockedDroppedAdvice":
    "{provider} memblokir pesan ini karena aturan keamanannya. Agen kini tidak melihat pesan ini. Kirim ulang permintaan dengan kata-kata lain. Jika {provider} juga memblokir pesan berikutnya, mulai obrolan baru.",
  "error.provider.claudeSafetyBlockedKeptAdvice":
    "{provider} memblokir pesan ini karena aturan keamanannya. Kirim ulang permintaan dengan kata-kata lain. Jika {provider} juga memblokir pesan berikutnya, mulai obrolan baru.",
  "error.provider.claudeSafetyBlockedThreadAdvice":
    "{provider} memblokir pesan ini karena aturan keamanannya. Kirim ulang permintaan dengan kata-kata lain. Jika {provider} juga memblokir pesan berikutnya, gunakan utas samping baru, atau mulai percakapan baru di pengaturan saluran.",
  "error.provider.claudeSafetyBlockedLinkedChatAdvice":
    "{provider} memblokir pesan ini karena aturan keamanannya. Kirim ulang permintaan dengan kata-kata lain. Jika {provider} juga memblokir pesan berikutnya, pilih penyedia lain untuk agen.",
  "error.provider.codexAudioRefused":
    "Model ini tidak dapat mendengarkan audio sehingga tidak menerima suara dalam obrolan ini. OpenBot memulai sesi Codex baru dengan riwayat obrolan. Untuk melanjutkan, kirim ulang permintaan dan minta agen bekerja tanpa suara tersebut. Untuk memeriksa suara, pilih model yang dapat mendengarkan audio di menu model agen.",
  "error.provider.codexAudioUnreadable":
    "Model gagal membaca audio dalam obrolan ini. OpenBot memulai sesi Codex baru dengan riwayat obrolan. Coba lagi. Jika Anda mengirim file audio, kirim file lain.",
  "error.provider.codexAccountSettingsUnreadable":
    "Codex gagal memuat pengaturan akun ChatGPT Anda sehingga agen berhenti. Coba lagi. Jika berhenti lagi, pilih Hubungkan kembali untuk ChatGPT di Pengaturan server → Penyedia.",
  "error.provider.imageTooSmall":
    "Model tidak menerima salah satu gambar di obrolan ini karena ukurannya terlalu kecil. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.imageTooLarge":
    "Model tidak menerima salah satu gambar di obrolan ini karena ukurannya terlalu besar. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.imageCountLimit":
    "Model tidak menerima obrolan ini karena terlalu banyak gambar. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.imageCountLimitRepeated":
    "Model kembali menolak obrolan ini karena terlalu banyak gambar. Satu tugas membuka lebih banyak gambar daripada yang diterima model ini sehingga sesi baru tidak akan membantu. Pilih Obrolan baru dan minta agen membuka lebih sedikit gambar di setiap langkah, atau pilih model yang menerima lebih banyak gambar.",
  "error.provider.imageUnreadable":
    "Model gagal membaca gambar di obrolan ini. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi. Jika Anda mengirim gambar, kirim gambar lain.",
  "error.provider.mediaUnreadable":
    "Model gagal membaca file di obrolan ini. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi. Jika Anda mengirim gambar atau file, kirim file lain. Jika kesalahan berlanjut, pilih model lain.",
  "error.provider.requestTooLarge":
    "Ukuran obrolan ini terlalu besar untuk dikirim ke model. Penyebabnya sering kali gambar di obrolan. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.opencodeSessionRejected":
    "OpenCode menolak permintaan tanpa memberikan alasan. Ini dapat terjadi pada obrolan panjang atau setelah pergantian model. OpenBot memulai sesi OpenCode baru dengan riwayat obrolan. Coba lagi. Jika kesalahan berlanjut, pilih model lain atau tingkat upaya lebih rendah.",
  "error.provider.opencodeInputRefused":
    "Model menolak isi obrolan ini tanpa memberikan alasan. Penyebabnya mungkin file dalam obrolan, seperti PDF atau gambar. OpenBot memulai sesi OpenCode baru dengan riwayat obrolan. Kirim ulang pesan tanpa file atau pilih model lain.",
  "error.provider.opencodeImageRequestCancelled":
    "Penyedia model menghentikan permintaan dengan gambar Anda tanpa memberikan alasan. OpenBot melanjutkan obrolan ini tanpa gambar tersebut. Kirim ulang pesan tanpa gambar atau pilih model yang dapat membaca gambar.",
  "error.provider.opencodeCompactionFailed":
    "Model gagal merangkum obrolan panjang ini untuk menyediakan ruang di jendela konteksnya. OpenBot memulai sesi OpenCode baru dengan riwayat obrolan. Coba lagi. Jika kesalahan berlanjut, pilih model yang lebih canggih.",
  "error.provider.museMcpStartupFault":
    "Muse gagal memulai server MCP dan memblokir MCP dalam sesi ini. OpenBot memulai sesi Muse baru dengan riwayat obrolan. Coba lagi. Jika kesalahan berlanjut, nonaktifkan Kendali Komputer atau server MCP yang gagal untuk agen ini.",
  "error.provider.claudeSessionMissing":
    "Claude Code gagal menemukan sesi tersimpan obrolan ini. OpenBot memulai sesi Claude Code baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.claudeMcpHistoryRefused":
    "Model gagal membaca panggilan alat sebelumnya di obrolan ini. OpenBot memulai sesi Claude Code baru dengan riwayat obrolan. Coba lagi. Jika kesalahan berlanjut, pilih model lain.",
  "error.provider.opencodeSessionMissing":
    "OpenCode gagal menemukan sesi tersimpan obrolan ini. OpenBot memulai sesi OpenCode baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.sessionTurnLimit":
    "Layanan model membatasi jumlah giliran per sesi dan obrolan ini telah mencapai batas tersebut. OpenBot memulai sesi {provider} baru dengan riwayat obrolan. Coba lagi.",
  "error.provider.grokSignIn": "Jalankan `grok login` atau atur XAI_API_KEY untuk menggunakan Grok.",
  "error.provider.acpSignInNoStart":
    "Penyedia gagal dimulai sehingga proses masuk tidak dapat dimulai. Coba lagi atau mulai ulang OpenBot.",
  "error.provider.acpSignInTimedOut": "Waktu masuk habis.",
  "error.provider.acpSignInStopped": "Proses masuk terhenti sebelum selesai.",
  "error.provider.geminiNoBrowserUseCode":
    "Komputer ini tidak memiliki browser untuk masuk dengan Google. Pilih Masuk dengan kode, buka tautan di perangkat apa pun, lalu tempelkan kode.",
  "error.provider.geminiOtherDeviceUseCode":
    "Gemini hanya dapat menampilkan halaman masuk di komputer yang menjalankannya. Pilih Masuk dengan kode, buka tautan di perangkat apa pun, lalu tempelkan kode.",
  "error.provider.geminiOtherDeviceAccount":
    "Gemini hanya dapat menampilkan halaman masuk di komputer yang menjalankannya. Pilih Tambahkan akun dengan kode, buka tautan di perangkat apa pun, lalu tempelkan kode.",
  "error.provider.geminiBrowserUnavailable":
    "Gemini gagal membuka halaman masuk. Instal browser dan xdg-utils, lalu hubungkan dari sesi desktop di host ini. Server tanpa desktop tidak dapat menyelesaikan proses masuk ini.",
  "error.provider.geminiBrowserOpenFailed":
    "Gemini gagal membuka halaman masuk di browser Anda. Periksa browser bawaan, lalu hubungkan kembali.",
  "error.provider.acpSignInFailed": "Proses masuk tidak selesai.",
  "error.provider.acpSignInFailedReason": "Proses masuk tidak selesai: {reason}",
  "error.provider.acpSignInNetwork":
    "Proses masuk gagal menghubungi server penyedia. Periksa koneksi jaringan dan pengaturan DNS komputer yang menjalankan OpenBot, lalu coba lagi.",
  "error.provider.acpSignOutFailed": "Proses keluar tidak selesai.",
  "error.provider.acpSignOutFailedReason": "Proses keluar tidak selesai: {reason}",
  "error.provider.acpSignInMethodMissing":
    "Penyedia ini tidak menawarkan metode masuk ini di komputer ini. Perbarui penyedia, lalu coba lagi.",
  "error.provider.httpsSignInLinkOnly": "Hanya tautan masuk HTTPS yang dapat dibuka di browser.",
  "error.provider.geminiKeyRefused":
    "Gemini menolak kunci API yang tersimpan. Ganti atau hapus kunci di Pengaturan, lalu hubungkan kembali.",
  "error.provider.geminiKeyRateLimited":
    "Gemini menolak permintaan karena kunci API Gemini yang tersimpan mencapai batas laju permintaan atau kuotanya. Kunci tersebut digunakan sebagai pengganti paket Google Anda. Tunggu beberapa menit atau pilih model lain, lalu coba lagi. Untuk menggunakan paket Google Anda, hapus kunci di Pengaturan.\n{detail}",
  "error.provider.geminiKeyQuotaZero":
    "Kunci API Gemini yang tersimpan tidak memiliki kuota untuk model ini. Kunci tersebut digunakan sebagai pengganti paket Google Anda. Pilih model lain atau hapus kunci di Pengaturan untuk menggunakan paket Google Anda.\n{detail}",
  "error.provider.geminiAccountSettingsUnreadable":
    "Gemini tidak dapat membuka file pengaturan akun ini sehingga tidak dapat masuk. Hapus akun ini dan tambahkan kembali.",
  "error.provider.geminiSettingsUnreadable":
    "Gemini tidak dapat membuka file pengaturannya di komputer ini sehingga tidak dapat masuk. Tutup aplikasi lain yang menggunakan Gemini, lalu tutup dan buka kembali OpenBot.",
  "error.provider.geminiVerificationRequired":
    "Google harus memverifikasi akun Anda sebelum Gemini dapat menjawab. Verifikasi akun Google di browser, lalu kirim ulang pesan Anda.",
  "error.provider.geminiSignInVerifyAccount":
    "Google harus memverifikasi akun Google ini sebelum Gemini dapat menggunakannya. Di tab Antigravity pertama di browser Anda, klik “Verify” dan selesaikan langkah-langkah Google. Lalu coba lagi.",
  "error.provider.geminiSignInAccountRefused":
    "Google tidak mengizinkan akun Google ini menggunakan Gemini. Tab Antigravity pertama di browser Anda menunjukkan alasannya. Perbaiki masalah di halaman itu, atau gunakan akun Google lain. Lalu coba lagi.",
  "error.provider.geminiSignInCheckUnreachable":
    "Gemini tidak dapat menghubungi Google untuk memeriksa status masuk. Periksa koneksi jaringan komputer yang menjalankan OpenBot, dan VPN atau proksinya jika digunakan. Lalu coba lagi.",
  "error.provider.geminiSignInGoogleUnreachable":
    "Google menerima proses masuk, tetapi setelah itu Gemini tidak dapat menghubungi Google. Periksa koneksi jaringan komputer yang menjalankan OpenBot, dan proksinya jika digunakan. Lalu coba lagi.",
  "error.provider.geminiSignInSetupFailed":
    "Google menerima proses masuk, tetapi tidak dapat menyiapkan Gemini untuk akun ini. Coba lagi nanti.",
  "error.provider.keyProviderRefused":
    "{provider} menolak kunci API yang tersimpan. Ganti atau hapus kunci di Pengaturan, lalu coba lagi.",
  "error.provider.keyProviderNoBalance":
    "Akun {provider} untuk kunci API yang tersimpan tidak memiliki saldo. Tambahkan kredit ke akun, lalu coba lagi.",
  "error.provider.keyProviderLowCredit":
    "Kredit akun {provider} untuk kunci API yang tersimpan tidak cukup untuk mendapatkan balasan dari model ini. Tambahkan kredit ke akun atau pilih model lain, lalu coba lagi.",
  "error.provider.modelServiceRefused":
    "Layanan model menolak permintaan. Pilih model lain atau periksa akses Anda ke model ini di layanan tersebut.",
  "error.provider.modelServiceRefusedReason":
    "Layanan model menolak permintaan: {reason}. Pilih model lain atau periksa akses Anda ke model ini di layanan tersebut.",
  "error.provider.openrouterGuardrailBlocked":
    "Perlindungan OpenRouter terhadap injeksi prompt memblokir permintaan ini. Kunci Anda berfungsi. Di openrouter.ai, atur Prompt injection detection ke Flag atau Off. Obrolan atau utas ini menyimpan teks yang diblokir. Jika tidak bisa mengubah setelan ini, lanjutkan di yang baru.",
  "error.provider.openrouterGuardrailBlockedPatterns":
    "Perlindungan OpenRouter terhadap injeksi prompt memblokir permintaan ini. Kunci Anda berfungsi. Di openrouter.ai, atur Prompt injection detection ke Flag atau Off. Obrolan atau utas ini menyimpan teks yang diblokir. Jika tidak bisa mengubah setelan ini, lanjutkan di yang baru.\nPola: {patterns}",
  "error.provider.messageTooLarge":
    "OpenBot menghentikan {provider} karena mengirim pesan berukuran lebih dari {limit} MB.",
  "error.provider.customAgentIdInvalid":
    "ID agen hanya boleh berisi huruf kecil, angka, atau `-` dan tidak boleh sama dengan ID penyedia bawaan.",
  "error.provider.customAgentEnvInvalid":
    "Nama variabel hanya boleh berisi huruf, angka, atau `_` dan tidak boleh diawali angka. Gunakan setiap nama sekali saja, maksimal 16 nama.",
  "error.provider.customAgentUsagePromptInvalid":
    "Perintah penggunaan harus berupa satu baris dengan panjang maksimal 256 karakter.",
  "error.provider.customAgentCommandInvalid":
    "Perintah harus berupa jalur lengkap, jalur yang diawali ~/, atau nama perintah tanpa spasi.",
  "error.provider.customAgentArgsInvalid": "Argumen tidak boleh berisi baris baru. Gunakan maksimal 32 argumen.",
  "error.provider.customAgentWindowsScript":
    "Argumen perintah .cmd atau .bat hanya boleh berisi huruf, angka, dan - _ . , : = @ + / \\.",
  "error.provider.customAgentNotFound": "OpenBot tidak dapat menemukan {command}. Masukkan jalur lengkap perintah.",
  "error.provider.customAgentProgramMissing":
    "OpenBot tidak dapat menemukan program {agent}. Di Pengaturan server → Penyedia, instal lagi dari Registri ACP, atau ubah perintahnya di Agen khusus.",
  "error.provider.customAgentCheckTimedOut": "Agen tidak menjawab dalam 20 detik.",
  "error.provider.customAgentCheckStopped": "Agen berhenti sebelum menjawab.",
  "error.provider.customAgentProtocolVersion": "Agen menggunakan ACP versi {version}. OpenBot menggunakan versi 1.",
  "error.provider.customAgentCheckFailed": "Agen tidak menjawab sebagai agen ACP.",
  "error.provider.customAgentRemoveBusy":
    "Tunggu hingga giliran aktif dan antrean selesai sebelum menghapus agen khusus ini.",
  "error.provider.customAgentNone": "Tidak ada agen khusus yang tersimpan.",
  "error.provider.customAgentsUnavailable":
    "Server ini tidak dapat mengubah agen khususnya. Perbarui OpenBot di server tersebut.",
  "error.provider.customAgentMissing": "Agen khusus ini belum tersimpan. Pilih model lain.",
  "error.provider.customAgentSignIn": "Masuk dengan perintah milik agen itu sendiri, lalu coba lagi.",
  "error.provider.customAgentsReadOnly":
    "Agen khusus yang tersimpan ditulis oleh versi OpenBot yang lebih baru atau filenya tidak dapat dibaca. Perbarui OpenBot untuk mengubahnya.",
  "error.provider.customAgentNoSecureStorage":
    "Komputer ini tidak memiliki penyimpanan aman sehingga nilai variabel lingkungan tidak dapat disimpan. Hapus nilainya dan coba lagi.",
  "error.provider.customAgentNotSaved": "Agen khusus ini belum disimpan. Segarkan daftar dan coba lagi.",
  "error.provider.customAgentWorkspaceOnly":
    "{reason}. Izin Hanya ruang kerja memblokir tindakan ini. Coba Akses penuh.",
  "error.provider.customAgentModelsNotListed": "{agent} tidak menampilkan daftar modelnya. {reason}",
  "error.provider.customAgentTooMany": "Anda dapat menyimpan maksimal {count} agen khusus.",
  "error.provider.customAgentEnvValueMissing": "Masukkan nilai untuk {name}.",
  "error.provider.off": "{provider} nonaktif di OpenBot. Aktifkan terlebih dahulu di pengaturan penyedia.",
  "error.provider.inUse": "Ada agen yang menggunakan {provider}. Ganti modelnya sebelum menonaktifkan penyedia ini.",
  "error.provider.useBusy": "Tunggu hingga pemeriksaan penyedia atau proses masuk selesai, lalu coba lagi.",
  "error.provider.useSettingsReadOnly":
    "Pengaturan penyedia yang tersimpan tidak dapat dibaca. Perbarui OpenBot sebelum mengubahnya.",
  "error.provider.useChangeFailed": "OpenBot gagal mengubah pengaturan penyedia.",
  "error.provider.accountsUnsupported": "{provider} hanya dapat menyimpan satu akun.",
  "error.provider.accountPoolUnsupported":
    "{provider} tidak dapat berbagi agen antar akun. Pilih akun untuk setiap agen.",
  "error.provider.accountNeedsConnection": "Hubungkan {provider} sebelum menambahkan akun lain.",
  "error.provider.usageResetUnsupported": "{provider} tidak dapat mereset batas penggunaan.",
  "error.provider.signOutUnsupported": "OpenBot tidak dapat memutuskan sesi masuk {provider}.",
  "error.provider.usageResetNotConnected": "Masuk lagi ke akun {provider} ini sebelum mereset penggunaannya.",
  "error.provider.accountLimit": "{provider} dapat menyimpan maksimal {limit} akun.",
  "error.provider.accountNotFound": "Akun {provider} ini tidak ada di komputer ini. Segarkan dan coba lagi.",
  "error.provider.accountAlreadyAdded": "Akun {provider} ini sudah terhubung.",
  "error.provider.accountAlreadyAddedFromBrowser":
    "Google masuk dengan akun {provider} yang sudah terhubung. Google menggunakan akun yang aktif di browser web Anda. Untuk menambahkan akun lain, pilih Tambahkan akun dengan kode, lalu pilih akun di halaman Google.",
  "error.provider.accountNeedsSignIn":
    "Akun {provider} ini sudah ada di daftar ({account}), tetapi perlu masuk lagi. Pilih Masuk lagi pada akun itu di Pengaturan server → Penyedia.",
  "error.provider.accountNeedsSignInFromBrowser":
    "Google masuk dengan akun {provider} yang sudah ada di daftar ({account}), tetapi perlu masuk lagi. Pilih Masuk lagi pada akun itu. Untuk menambahkan akun lain, pilih Tambahkan akun dengan kode, lalu pilih akun di halaman Google.",
  "error.provider.accountDefault": "Akun {provider} pertama tidak dapat dihapus.",
  "error.provider.accountUsesKey":
    "Akun {provider} ini menggunakan kunci API yang tersimpan dan tidak memiliki sesi masuk. Ubah kunci di Pengaturan server → Penyedia.",
  "error.provider.accountNeedsKey":
    "Ada akun {provider} selain akun pertama yang menggunakan kunci API. Perbarui OpenBot di perangkat ini, lalu coba lagi.",
  "error.provider.accountKeyRefused": "{provider} tidak menerima kunci API ini. Periksa kunci, lalu coba lagi.",
  "error.provider.accountKeyUnreachable":
    "OpenBot gagal menghubungi {provider} untuk memeriksa kunci API. Periksa koneksi internet, lalu coba lagi.",
  "error.provider.accountKeySignedOut":
    "{provider} tidak lagi menerima kunci API akun ini. Berikan kunci baru untuk akun tersebut.",
  "error.provider.accountInUse": "Ada agen yang sedang bekerja di akun ini. Coba lagi setelah agen berhenti.",
  "error.provider.accountsReadOnly":
    "Akun penyedia yang tersimpan tidak dapat dibaca. Perbarui OpenBot sebelum mengubahnya.",
  "error.provider.accountSignedOut": "Anda sudah keluar dari akun {provider} ini. Masuk lagi.",
  "error.provider.poolSignedOut": "Akun 1 {provider} sudah keluar. {reason}",
  "error.provider.poolSignedOutNamed": "Akun {provider} “{account}” sudah keluar. {reason}",
  "error.provider.poolLeftOut":
    "Semua akun lain berada di luar kumpulan. Masuk lagi atau kembalikan akun ke kumpulan di Pengaturan server > Penyedia.",
  "error.provider.poolLimited":
    "Semua akun lain mencapai batas penggunaan. Masuk lagi di Pengaturan server > Penyedia, atau kirim ulang pesan setelah batas direset.",
  "error.provider.poolLimitedUntil":
    "Semua akun lain mencapai batas penggunaan. Masuk lagi di Pengaturan server > Penyedia, atau kirim ulang pesan setelah {time}.",
  "error.provider.poolLeftOutOrLimited":
    "Akun lain berada di luar kumpulan atau mencapai batas penggunaan. Masuk lagi atau kembalikan akun ke kumpulan di Pengaturan server > Penyedia.",
  "error.provider.poolNoneReady":
    "Tidak ada akun lain yang siap di kumpulan. Masuk lagi atau periksa akun di Pengaturan server > Penyedia.",
  "error.provider.sessionSettingUnavailable": "Pengaturan ini tidak tersedia dalam sesi penyedia saat ini.",
  "error.provider.sessionSettingInvalid": "Nilai ini tidak tersedia untuk pengaturan tersebut.",
  "error.provider.sessionSettingsBusy": "Tunggu hingga giliran saat ini selesai sebelum mengubah pengaturan sesi.",
  "error.provider.sessionSettingsTimedOut": "Sesi agen tidak merespons tepat waktu. Coba lagi.",
  "error.provider.piOutdated":
    "Versi Pi {version} terlalu lama. Instal Pi 1.1.0 atau yang lebih baru untuk dukungan RPC dan MCP bawaan.",
  "error.provider.nativeMissing": "CLI {provider} belum terinstal. Unduh di Pengaturan.",
  "error.provider.nativeNotStarted":
    "OpenBot menemukan {provider} yang Anda instal, tetapi gagal memulainya. Perbarui atau instal ulang {provider}, lalu coba lagi.",
  "error.provider.nativeManagedNotStarted":
    "{provider} gagal dimulai di komputer yang menjalankan server ini. Mulai ulang OpenBot di komputer itu. Jika masih gagal dimulai, pilih Bantuan > Laporkan masalah.",
  "error.provider.nativeVersionUnreadable": "Gagal membaca versi CLI {provider}.",
  "error.provider.piSessionBusy": "Tunggu hingga giliran Pi saat ini selesai.",
  "error.provider.acpSessionBusy": "{provider} masih menyelesaikan giliran yang dihentikan. Coba lagi sebentar lagi.",
  "error.provider.acpSettingsConflict":
    "{provider} mengubah obrolan ini saat OpenBot menerapkan pengaturannya. Coba lagi.",
  "error.provider.acpSessionStale": "{provider} gagal memuat versi terbaru obrolan ini. Kirim ulang pesan Anda.",
  "error.provider.acpModelNotOffered":
    "{provider} sedang tidak menawarkan {model}. Pilih model lain untuk agen ini, lalu coba lagi.",
  "error.provider.piStopped": "Pi tidak berjalan. Hubungkan Pi dan coba lagi.",
  "error.provider.piStartTimeout": "{provider} terlalu lama untuk dimulai. Mulai ulang {provider} untuk mencoba lagi.",
  "error.provider.piSessionMissing": "File sesi Pi tidak tersedia di komputer ini.",
  "error.provider.piResumeCancelled": "Pi membatalkan proses melanjutkan sesi. Coba lagi.",
  "error.provider.piSessionIdentity": "Pi mengembalikan sesi yang berbeda. Sesi yang tersimpan tidak diganti.",
  "error.provider.piExtensionFailed":
    "Pi berhenti karena gagal memuat ekstensi. Hapus atau perbarui ekstensi ini, lalu coba lagi. {detail}",
  "error.provider.piWorkspaceOnlyBlocked":
    "Pi berhenti karena izin Hanya ruang kerja memblokir file yang digunakannya. Coba Akses penuh.",
  "error.provider.piThreadStopped":
    "Pi berhenti tiba-tiba sebelum menyelesaikan giliran ini. Kirim pesan untuk melanjutkan.",
  "error.provider.piModelInvalid": "Pilih model Pi yang mencantumkan penyedianya.",
  "error.provider.piToolInvalid": "Alat mengembalikan hasil yang tidak valid.",
  "error.provider.piSignIn": "Gunakan /login di Pi pada komputer host. Tutup Pi setelah proses masuk selesai.",
  "error.provider.museBusy": "Sesi Muse sedang sibuk.",
  "error.provider.museStopped": "Klien Muse tidak berjalan.",
  "error.provider.museUnexpectedProvider": "Muse mengembalikan penyedia model yang tidak sesuai.",
  "error.provider.museNoActiveTurn": "Muse tidak memiliki giliran aktif yang dapat diarahkan.",
  "error.provider.museInvalidProtocol": "Muse mengembalikan respons protokol yang tidak valid.",
  "error.provider.museNotStarted": "Muse gagal dimulai.",
  "error.provider.museNativeWindows": "Muse memerlukan program asli Windows yang dapat dijalankan.",
  "error.provider.museStartTimeout": "Waktu inisialisasi Muse habis.",
  "error.provider.museStartStopped": "Muse berhenti saat inisialisasi.",
  "error.provider.museProtocolVersion": "Versi protokol Muse tidak didukung.",
  "error.provider.museHistoryRequired": "Muse harus menyimpan riwayat sesi.",
  "error.provider.museRequestUnsupported": "Permintaan server Muse tidak didukung.",
  "error.provider.museConnectionFailed":
    "Koneksi Muse gagal. Lanjutkan percakapan untuk memulihkan riwayat yang tersimpan.",
  "error.provider.museChatStopped": "Muse berhenti saat menulis balasan ini. Kirim ulang pesan Anda.",
  "error.provider.museUnknownSession": "Sesi Muse tidak dikenal.",
  "error.provider.museInvalidToolResult": "Hasil alat OpenBot tidak valid.",
  "error.provider.museMcpRequired": "Muse harus mendukung server MCP sesi.",
  "error.provider.museSessionMismatch": "Muse mengembalikan sesi yang berbeda.",
  "error.provider.museCompactRejected": "Muse tidak menerima pemadatan.",
  "error.provider.museTurnMismatch": "Muse mengembalikan giliran yang berbeda.",
  "error.provider.museHistoryMismatch": "Riwayat Muse mencakup lebih dari satu sesi.",
  "error.provider.museRecoveryFailed": "Muse gagal memulihkan peristiwa yang hilang.",
  "error.provider.museHistoryStalled": "Kursor riwayat Muse tidak bergerak maju.",
  "error.provider.museApprovalUnavailable": "Muse tidak menawarkan jawaban persetujuan ini.",
  "error.provider.museHistoryOwner": "Riwayat Muse berasal dari sesi lain.",
  "error.provider.museHistoryMissing": "Muse tidak mengembalikan riwayat sesi.",
  "error.provider.museEmptyInput": "Muse memerlukan teks atau gambar.",
  "error.provider.museMethodUnsupported": "Muse tidak mendukung {method}.",
  "error.provider.museTurnFailed": "Giliran Muse gagal.",
  "error.provider.museModelUnavailable":
    "Muse tidak dapat menggunakan model ini. Muse mungkin tidak tersedia di negara tempat agen ini berjalan atau akun ini tidak memiliki akses ke model tersebut. Pilih model lain, lalu coba lagi.\n{detail}",
  "error.provider.museSavedKeyFailed":
    "Muse gagal menyelesaikan permintaan ini. Muse menggunakan kunci API Meta yang tersimpan, bukan data masuk Anda. Ganti kunci atau hapus di Pengaturan untuk menggunakan data masuk Anda.\n{detail}",
  "error.provider.museProfileUnsupported":
    "Muse tidak dapat membuat profil tanpa akses ke alat eksternal. Gunakan penyedia lain untuk membuat profil, lalu pilih Muse untuk agen.",
  "error.provider.museAuthUnverified":
    "Autentikasi Muse belum diverifikasi. Hubungkan di komputer host atau atur kunci API Meta.",
  "error.provider.museSignIn": "Masuk ke Muse di komputer host untuk melanjutkan.",
  "error.provider.inceptionSignIn": "Tambahkan kunci API Inception untuk melanjutkan.",
  "error.provider.deepseekSignIn": "Tambahkan kunci API DeepSeek untuk melanjutkan.",
  "error.provider.openrouterKeyLimit":
    "Permintaan ini melebihi batas pengeluaran kunci API OpenRouter yang tersimpan. Periksa batas di halaman Keys di OpenRouter.",
  "error.provider.openrouterInFlightBudget":
    "Permintaan aktif Anda mencapai batas pengeluaran sementara OpenRouter. Tunggu sebentar, lalu coba lagi.",
  "error.provider.openrouterCreditLimit":
    "OpenRouter menolak permintaan ini. Di OpenRouter, periksa batas kunci API di bagian Keys dan saldo di bagian Credits. Anda juga dapat mencoba model yang lebih murah.",
  "error.provider.openrouterSignIn": "Tambahkan kunci API OpenRouter untuk melanjutkan.",
  "error.provider.terminalLoginFailed":
    "Terminal masuk gagal dibuka. Buka CLI penyedia di host ini dan masuk di sana, lalu segarkan daftar penyedia.",
  "error.provider.nativeArchiveInvalid": "Unduhan penyedia tidak berisi instalasi yang valid.",
  "error.provider.nativeChecksum": "Instalasi penyedia gagal dalam pemeriksaan integritas.",
  "error.provider.registryUnavailable": "Registri ACP tidak tersedia. Coba lagi.",
  "error.provider.registryInvalid": "Registri ACP mengembalikan data yang tidak valid.",
  "error.provider.registryMissing": "Agen ini tidak ada dalam registri ACP.",
  "error.provider.registryBusy": "Instalasi agen ini sedang berlangsung.",
  "error.provider.registryCancelled": "Instalasi agen dibatalkan.",
  "error.provider.registryPrerequisite": "Instal {tool} di host sebelum menginstal agen ini.",
  "error.provider.registryBindingChanged": "Agen khusus berubah selama instalasi. Coba lagi.",
  "error.provider.registryInstallFailed": "Instalasi agen gagal. Instalasi sebelumnya tidak berubah.",
  "error.provider.hermesInstallFailed": "Hermes Agent gagal diinstal. Coba lagi atau gunakan panduan instalasi.",
  "error.provider.hermesNeedsGitCurl": "Hermes Agent memerlukan git dan curl. Instal keduanya, lalu coba lagi.",
  "error.provider.registryRemoveBusy":
    "Tunggu hingga instalasi agen dan pekerjaan ACP yang aktif selesai sebelum menghapusnya.",
} as const satisfies PartialTranslation<typeof source>;
