import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/agent";

export const messages = {
  "error.agent.followUpsChange": "Gagal mengubah Mode proaktif. Periksa akses Anda dan coba lagi.",
  "error.agent.followUpsStale": "Mode proaktif berubah di perangkat lain. Muat ulang.",
  "error.agent.followUpsRead": "Gagal memuat Mode proaktif.",
  "error.agent.historyUnavailable":
    "Riwayat untuk permintaan ini tidak tersedia. Baca lagi riwayat terbaru, atau gunakan channel_history untuk tugas di saluran.",
  "error.agent.historyArgumentsInvalid":
    "Argumen riwayat salah: {detail} Perbaiki argumen dan coba lagi. Gunakan openbot.tool_describe untuk melihat skema.",
  "error.agent.toolRequestInvalid":
    "Argumen pencarian alat tidak valid. Gunakan skema yang ditetapkan dan nama lengkap asli alat.",
  "error.agent.mcpTaskToolsOff":
    "Alat tidak dijalankan. Alat OpenBot nonaktif dalam tugas yang dikirim oleh server lain atau aplikasi. Hanya delegasi yang berjalan, jika akses pengirim mengizinkannya. Jangan mencoba alat OpenBot lain dalam tugas ini. Berikan jawaban Anda sebagai teks. Jika alat dari server yang mengirim tugas menerima file, Anda dapat mengirim file dengan alat itu.",
  "error.agent.toolCallArgumentsNotObject":
    "Alat tidak dijalankan. Dalam tool_call, nilai arguments harus berupa objek JSON, bukan teks. Kirim ulang panggilan dengan objek sebagai nilai arguments.",
  "error.agent.toolCallDiscoveryTool":
    "Alat tidak dijalankan. tool_call tidak dapat menjalankan openbot.tool_search atau openbot.tool_describe. Panggil keduanya secara langsung dengan argumen yang sama.",
  "error.agent.toolCallEnvelopeKeys":
    "Alat tidak dijalankan. tool_call hanya menerima name dan arguments. Masukkan argumen alat sebagai objek di arguments, lalu kirim ulang panggilan.",
  "error.agent.toolCallMissingName":
    "Alat tidak dijalankan. Nama tidak ada dalam tool_call. Masukkan nama lengkap dari tool_search di name, misalnya openbot.history_read, lalu kirim ulang panggilan.",
  "error.agent.toolCallUnknownTool":
    "Alat tidak dijalankan. tool_call tidak menemukan alat dengan nama ini. Gunakan nama lengkap persis seperti yang diberikan tool_search, misalnya openbot_browser.snapshot.",
  "error.agent.toolCallUnknownToolSuggest":
    "Alat tidak dijalankan. tool_call tidak menemukan alat dengan nama ini. Nama lengkapnya mungkin {name}. Jika benar, kirim ulang panggilan dengan nama itu.",
  "error.agent.toolCallNullValue":
    "Alat tidak dijalankan. {name} memerlukan objek atau daftar di {paths}, tetapi semua item daftar ini diterima sebagai null. Kirim ulang panggilan dengan setiap item tersebut dalam bentuk string yang berisi JSON-nya.",
  "error.agent.toolDescribeUnknownNames":
    "tool_describe tidak menemukan alat OpenBot bernama {names}. Alat ini hanya menjelaskan alat OpenBot dan browser yang tercantum di openbot.tool_search, bukan alat MCP.",
  "error.agent.toolDescribeDiscoveryNames":
    "Panggil {names} secara langsung. tool_describe tidak menjelaskan alat pencarian alat.",
  "error.agent.routineScheduleArgumentsInvalid":
    "Jadwal rutinitas tidak valid: {detail} Perbaiki jadwal dan coba lagi. Gunakan openbot.tool_describe untuk melihat skema.",
  "error.agent.approvalWhileDeleting": "Persetujuan tidak dapat diberikan saat agen sedang dihapus.",
  "error.agent.accessLocalOnly": "Akses agen hanya dapat diubah di komputer yang menjalankan agen.",
  "error.agent.duplicateCleanupFailed": "Gagal menduplikasi agen dan menghapus salinan yang tidak lengkap.",
  "error.agent.commitEffectsFailed": "Transaksi sudah dikonfirmasi, tetapi efek yang disimpan gagal dijalankan.",
  "error.agent.settingsLocalOnly": "Pengaturan agen hanya dapat diubah di komputer yang menjalankan agen.",
  "error.agent.skillsLocalOnly": "Keahlian hanya dapat diubah di komputer yang menjalankan agen.",
  "error.agent.addLocalOnly": "Agen hanya dapat ditambahkan di komputer yang menjalankannya.",
  "error.agent.joinedServerUpdate": "Agen di server yang Anda ikuti tidak dapat diperbarui dari sini.",
  "error.agent.searchQueryRequired": "Masukkan kata kunci pencarian.",
  "error.agent.searchTimedOut": "Pencarian terlalu lama. Gunakan kata yang lebih spesifik dan coba lagi.",
  "error.agent.searchBusy": "Terlalu banyak pencarian sedang berjalan. Coba lagi sebentar lagi.",
  "error.agent.messageTooLong": "Pesan terlalu panjang.",
  "error.agent.messageOrAttachmentRequired": "Masukkan pesan atau lampiran.",
  "error.agent.promptAnswersTooLong": "Jawaban terlalu panjang.",
  "error.agent.gone": "Agen ini sudah tidak ada.",
  "error.agent.instructionsTooLarge":
    "File instruksi terlalu besar untuk dibuka di sini. Persingkat isinya di editor teks.",
  "error.agent.instructionsOutside":
    "File instruksi mengarah ke lokasi di luar ruang kerja agen sehingga OpenBot tidak membukanya.",
  "error.agent.instructionsReadFailed": "Gagal membaca file instruksi.",
  "error.agent.instructionsSaveFailed": "Gagal menyimpan file instruksi.",
  "error.agent.profileGenerationBusy": "Pembuatan profil sedang sibuk. Coba lagi sebentar lagi.",
  "error.agent.instructionsHiddenSecrets":
    "Instruksi berisi rahasia yang tidak dapat dilihat skrip. Ubah instruksi di pengaturan agen di OpenBot.",
  "error.agent.instructionsChanged":
    "Agen mengubah file instruksi. Perubahan terakhir Anda tidak tersimpan. Ulangi perubahan itu.",
  "error.agent.initialMessageRequired": "Masukkan pesan awal.",
  "error.agent.initialMessageTooLong": "Pesan awal terlalu panjang.",
  "error.agent.setupCleanupFailed": "Gagal menyiapkan agen dan menghapus agen yang belum selesai dibuat.",
  "error.agent.modelUnavailable": "Model agen yang dipilih tidak tersedia.",
  "error.agent.modelProviderNotConnected":
    "Model agen “{model}” yang dipilih tidak tersedia karena {provider} belum terhubung.",
  "error.agent.modelProviderFailed":
    "Model agen “{model}” yang dipilih tidak tersedia. Terjadi kesalahan pada {provider}: {detail}",
  "error.agent.modelProviderFailedCheck":
    "Model agen “{model}” yang dipilih tidak tersedia. Periksa {provider} di Pengaturan server > Penyedia, lalu coba lagi. Kesalahan terakhir: {detail}",
  "error.agent.modelProviderSignInRequired":
    "Model agen “{model}” yang dipilih tidak tersedia karena Anda harus masuk ke {provider}. Masuk ke {provider}, lalu coba lagi.",
  "error.agent.modelProviderNotInstalled":
    "Model agen “{model}” yang dipilih tidak tersedia karena {provider} belum terinstal.",
  "error.agent.modelProviderOutdated":
    "Model agen “{model}” yang dipilih tidak tersedia karena {provider} perlu diperbarui.",
  "error.agent.modelListEmpty":
    "Model agen “{model}” yang dipilih tidak tersedia karena {provider} tidak mencantumkan model apa pun. Kesalahan terakhir: {detail}",
  "error.agent.modelListEmptyNoError":
    "Model agen “{model}” yang dipilih tidak tersedia karena {provider} tidak mencantumkan model apa pun.",
  "error.agent.modelNotInProviderList":
    "Model agen “{model}” yang dipilih tidak tersedia karena tidak tercantum di {provider}.",
  "error.agent.modelVariantNotListed":
    "Model agen “{model}” yang dipilih tidak tersedia karena tidak tercantum di {provider}. Gunakan salah satu nilai yang dicantumkan {provider} untuk model ini: {models}.",
  "error.agent.modelProviderMismatch": "Model yang dipilih bukan milik penyedia itu.",
  "error.agent.modelNotListed": "Model “{model}” tidak tersedia. Model yang tersedia: {models}.",
  "error.agent.providerNotListed":
    "Saat ini tidak ada model {provider} yang tersedia. Panggil list_models untuk melihat model yang tersedia.",
  "error.agent.providerNotReady":
    "{provider} tidak dapat dijalankan saat ini: {reason} Pengguna dapat memperbaikinya di {settings}.",
  "error.agent.providerOff": "{provider} dinonaktifkan. Pengguna dapat mengaktifkannya di {settings}.",
  "error.agent.creatorModelNotListed":
    "Model Anda “{model}” saat ini tidak ada di daftar model sehingga agen baru tidak dapat memakainya untuk memulai. Coba lagi dalam beberapa detik, atau atur provider dan model sesuai dengan model yang ditampilkan list_models.",
  "error.agent.reasoningEffortUnsupported":
    "Model “{model}” tidak mendukung tingkat upaya penalaran “{effort}”. Tingkat yang didukung: {efforts}.",
  "error.agent.reasoningEffortNotConfigurable":
    "Model “{model}” tidak memiliki pengaturan upaya penalaran sehingga tingkat upayanya tidak dapat diubah.",
  "error.agent.providerNotConnected": "{provider} belum terhubung. Hubungkan di Pengaturan server → Penyedia.",
  "error.agent.noStartingModelInSettings":
    "Tidak ada model yang tersedia di {provider} maupun di penyedia lain yang sudah Anda masuki. Masuk ke penyedia atau ubah penyedia bawaan di Pengaturan server → Penyedia.",
  "error.agent.noStartingModel":
    "Tidak ada model yang tersedia di {provider} maupun di penyedia lain yang sudah Anda masuki. Masuk ke penyedia atau ubah penyedia bawaan di Penyedia & izin.",
  "error.agent.waitBeforeProviderChange": "Tunggu hingga giliran aktif dan antrean selesai sebelum mengganti penyedia.",
  "error.agent.waitForTasksBeforeProviderChange":
    "Tugas agen ini sedang berjalan. Tunggu hingga selesai atau hentikan tugas sebelum mengganti penyedia.",
  "error.agent.waitBeforeClearContext": "Tunggu hingga giliran aktif dan antrean selesai sebelum memulai obrolan baru.",
  "error.agent.waitBeforeCompactContext": "Tunggu hingga giliran aktif dan antrean selesai sebelum memadatkan konteks.",
  "error.agent.waitBeforeDeleteHistory": "Tunggu hingga giliran aktif dan antrean selesai sebelum menghapus riwayat.",
  "error.agent.compactContextUnavailable": "Agen ini tidak dapat memadatkan konteksnya saat ini.",
  "error.agent.unknown": "Agen tidak dikenal: {id}",
  "error.agent.onlyUserWidensSettings":
    "Hanya pengguna yang dapat memberi agen Akses penuh atau mengaktifkan Kendali Komputer. Minta pengguna mengubahnya di pengaturan agen.",
  "error.agent.queuedMessageCreateFailed": "Gagal membuat pesan dalam antrean.",
  "error.agent.messageUnavailable": "Pesan sudah tidak tersedia.",
  "error.agent.hostLimit": "Satu host dapat memiliki hingga {limit} agen.",
  "error.agent.changedWhileDuplicating": "Agen berubah saat diduplikasi. Coba lagi.",
  "error.agent.duplicatedAgentGone": "Salinan agen sudah tidak ada.",
  "error.agent.stateCorrupt":
    "Data status agen rusak atau berasal dari versi OpenBot yang lebih baru. OpenBot tidak akan menimpanya.",
  "error.agent.oldRoleField":
    "Profil agen yang tersimpan menggunakan kolom role lama. Perbarui data sebelum memulai OpenBot.",
  "error.agent.duplicateIds": "Data status agen berisi ID agen duplikat. OpenBot tidak akan menimpanya.",
  "error.agent.copyNameFailed": "OpenBot gagal membuat nama unik untuk salinan agen.",
  "error.agent.endpointRemoved": "Endpoint yang digunakan agen ini telah dihapus. Pilih model lain untuk agen ini.",
  "error.agent.turnStalled":
    "{provider} berhenti merespons sehingga OpenBot mengakhiri giliran ini. Kirim ulang pesan atau pilih model lain.",
  "error.agent.stepStalled":
    "Langkah “{detail}” tidak menunjukkan kemajuan dalam waktu lama sehingga OpenBot mengakhiri giliran ini. Kirim ulang pesan.",
  "error.agent.promptCancelled": "{provider} membatalkan pesan ini sebelum mulai memprosesnya. Kirim ulang pesan.",
  "error.agent.toolLoopStopped":
    "{provider} berkali-kali mengulangi langkah yang gagal sehingga OpenBot menghentikan giliran ini. Kirim ulang pesan atau pilih model lain.",
  "error.agent.repeatedStepStopped":
    "{provider} mengulangi langkah yang sama berkali-kali sehingga OpenBot menghentikan giliran ini. Kirim ulang pesan atau pilih model lain.",
  "error.agent.repetitionStopped":
    "{provider} terus-menerus menulis teks yang sama sehingga OpenBot menghentikan giliran ini. Kirim ulang pesan atau pilih model lain.",
  "error.agent.answerCutOff":
    "Agen berhenti sebelum menyelesaikan jawabannya sehingga jawaban tidak lengkap. Kirim ulang pesan.",
  "error.agent.compactionConnectionLost":
    "Koneksi terputus saat agen memadatkan konteksnya sehingga tugas berhenti. Periksa koneksi internet, lalu kirim pesan untuk melanjutkan.",
  "error.agent.compactionConnectionLostAddress":
    "Koneksi terputus saat agen memadatkan konteksnya sehingga tugas berhenti. Periksa koneksi internet. Pastikan juga nilai {variable} di bagian Variabel dalam pengaturan {provider} adalah alamat API layanan model Anda, yang biasanya berakhiran /v1. Lalu kirim pesan.",
  "error.agent.compactionLoopStopped":
    "{provider} berkali-kali memadatkan konteks, tetapi konteks tetap terlalu penuh untuk melanjutkan. OpenBot menghentikan giliran ini. Pilih model dengan jendela konteks yang lebih besar. Jika Anda atau agen mengubah waktu pemadatan {provider}, batalkan perubahan itu.",
  "error.agent.compactionLoopFreshSession":
    "{provider} berkali-kali memadatkan konteks, tetapi konteks tetap terlalu penuh untuk melanjutkan. OpenBot menghentikan giliran ini. Pesan Anda berikutnya akan memulai sesi {provider} baru di obrolan ini. Agen mungkin melupakan beberapa detail pekerjaan sebelumnya, jadi ulangi informasi penting.",
  "error.agent.compactionRepeatStopped":
    "{provider} harus berulang kali mempersingkat obrolan ini dalam satu giliran karena file atau hasil alat terlalu besar untuk jendela konteks model. OpenBot menghentikan giliran ini. Minta agen membaca bagian file yang lebih kecil atau pilih model dengan jendela konteks yang lebih besar.",
  "error.agent.selectedGone": "Agen yang dipilih sudah tidak ada.",
  "error.agent.profileEndpointsChanged": "Endpoint khusus berubah selama proses pembuatan. Coba lagi.",
  "error.agent.profileInvalid": "Penyedia mengembalikan profil yang tidak valid. Coba ubah prompt Anda.",
  "error.agent.profileSectionUnavailable":
    "Bagian yang dibuat tidak tersedia. Coba lagi atau pilih bagian secara manual.",
  "error.agent.profileTimedOut": "Waktu pembuatan profil habis. Coba lagi.",
  "error.agent.profileDisconnected": "Koneksi ke penyedia terputus saat membuat profil.",
  "error.agent.profileToolUse": "Penyedia mencoba menggunakan alat. Coba ubah prompt Anda.",
  "error.agent.profileFailed": "Penyedia gagal membuat profil. Coba lagi.",
  "error.agent.profileTooLarge": "Profil yang dibuat terlalu besar. Coba gunakan prompt yang lebih singkat.",
  "error.agent.profileNotStarted": "Penyedia gagal memulai pembuatan profil.",
  "error.agent.deletionBusy": "Penghapusan agen sedang berlangsung.",
  "error.agent.stopBeforeDelete": "Hentikan agen dan batalkan pesan dalam antreannya sebelum menghapus agen.",
  "error.agent.setupGuideProtected":
    "Anda dapat menyembunyikan atau memindahkan agen OpenBot. Anda tidak dapat menghapusnya.",
  "error.agent.deleteIncomplete": "Sebagian data agen gagal dihapus. Coba hapus agen lagi.",
  "error.agent.deleteDataDamaged":
    "Data OpenBot di komputer yang menjalankan agen ini rusak, sehingga agen tidak dapat dihapus. Mencoba lagi tidak akan membantu. Beberapa file agen ini mungkin sudah terhapus. Simpan salinan folder data OpenBot di komputer tersebut.",
  "error.agent.deleteRepairLater":
    "Data OpenBot di komputer yang menjalankan agen ini rusak dan OpenBot tidak dapat memperbaikinya sekarang. Agen tidak dihapus, tetapi beberapa filenya mungkin sudah terhapus. Pastikan komputer tersebut memiliki ruang disk kosong dan tidak sedang sibuk, lalu hapus agen lagi nanti.",
  "error.agent.deleteFolderInUse":
    "Agen lain masih menggunakan folder agen ini untuk tugasnya. Hapus lagi agen ini setelah tugas itu selesai atau setelah Anda memulai ulang OpenBot.",
  "error.agent.deleteFolderLocked":
    "Program lain masih menggunakan folder agen ini, misalnya program yang dimulai oleh agen. Tutup program itu atau mulai ulang komputer yang menjalankan agen ini, lalu hapus agen lagi.",
  "error.agent.deleteFolderNoPermission":
    "OpenBot tidak memiliki izin untuk menghapus beberapa file di folder agen ini. Minta administrator komputer yang menjalankan agen ini untuk menghapus file tersebut, lalu hapus agen lagi.",
  "error.agent.deleteWhenFolderFree":
    "Tugas lain di OpenBot masih menggunakan folder agen ini. OpenBot akan menghapus agen ini setelah tugas itu selesai. Jika OpenBot ditutup atau dimulai ulang sebelum itu, hapus agen ini lagi.",
  "error.agent.duplicationBusy": "Agen ini sedang diduplikasi.",
  "error.agent.waitBeforeDuplicate": "Tunggu hingga agen selesai dan antreannya kosong sebelum menduplikasinya.",
  "error.agent.saveOtherAgent": "Data tersimpan ini milik agen lain.",
  "error.agent.savedGone": "Agen yang disimpan sudah tidak ada.",
  "error.agent.storedProfileUnreadable":
    "Nilai “{field}” pada salah satu profil agen yang tersimpan tidak dapat dibaca. Perbarui data sebelum memulai OpenBot.",
  "error.agent.storedProfileUnreadableId":
    "Nilai “{field}” pada profil agen {id} yang tersimpan tidak dapat dibaca. Perbarui data sebelum memulai OpenBot.",
  "error.agent.queueEditRejected": "Perubahan antrean ditolak: {reason}",
  "error.agent.computerUseLocalOnly": "Kendali Komputer hanya dapat diubah di komputer yang menjalankan agen.",
  "error.agent.automationLocalOnly": "Skrip lokal hanya dapat diizinkan di komputer yang menjalankan agen.",
  "error.agent.newChatLocalOnly":
    "Hanya komputer yang menjalankan agen yang dapat mengizinkannya memulai obrolan baru.",
  "error.agent.quickAcknowledgementLocalOnly": "Pengaturan ini hanya dapat diubah di komputer yang menjalankan agen.",
  "error.agent.sideQuestionBusy": "Terlalu banyak pertanyaan sampingan sedang diproses. Coba lagi sebentar lagi.",
  "error.agent.sideQuestionFailed": "Agen gagal menjawab pertanyaan sampingan. Coba lagi.",
  "error.agent.webSearchSignIn": "Pencarian web mengharuskan Anda masuk ke Codex dengan akun ChatGPT.",
  "error.agent.webSearchBusy":
    "Terlalu banyak pencarian dan pertanyaan sampingan sedang diproses. Coba lagi sebentar lagi.",
  "error.agent.webSearchFailed": "Pencarian web belum selesai. Coba lagi.",
  "error.agent.busyMessageModeLocalOnly":
    "Cara menangani pesan saat agen bekerja hanya dapat diatur di komputer yang menjalankan agen.",
  "error.agent.backupModelsLocalOnly": "Model cadangan hanya dapat diatur di komputer yang menjalankan agen.",
  "error.agent.backupModelsAtLimit":
    "Belum ada model cadangan yang dapat mengambil alih. Semua model telah mencapai batas penggunaan atau baru saja gagal. Beberapa model dalam satu akun dapat berbagi batas yang sama. Untuk langsung melanjutkan, tambahkan model cadangan dari penyedia atau akun lain, atau tunggu hingga batas direset.",
  "error.agent.backupModelsWorkspaceOnly":
    "Belum ada model cadangan yang dapat mengambil alih. Di Windows dan Linux, model cadangan agen ini tidak berfungsi dengan izin Hanya ruang kerja. Untuk langsung melanjutkan, ubah Izin menjadi Akses penuh di pengaturan agen, tambahkan model cadangan dari Claude atau ChatGPT, atau tunggu hingga batas direset.",
  "error.agent.taskLimitLocalOnly": "Batas tugas hanya dapat diatur di komputer yang menjalankan agen.",
  "error.agent.localScriptsOff": "Agen ini tidak mengizinkan skrip lokal.",
  "error.agent.localScriptsRateLimited":
    "Dalam satu jam terakhir, skrip lokal mengirim {limit} permintaan pesan atau rutinitas ke agen ini. Coba lagi nanti.",
  "error.agent.automationOff": "Agen ini tidak mengizinkan skrip lokal menjalankan rutinitasnya.",
  "error.agent.automationPayloadTooLong": "Panjang data melebihi {limit} karakter.",
  "error.agent.automationRateLimited":
    "Dalam satu jam terakhir, skrip lokal menjalankan rutinitas agen ini {limit} kali. Coba lagi nanti.",
  "error.agent.workspaceOnlyMacOnly":
    "Untuk penyedia ini, izin Hanya ruang kerja hanya tersedia di macOS. Pilih Akses penuh di pengaturan agen.",
  "error.agent.lowMemory":
    "Memori server ini hampir habis. Pesan Anda masuk antrean dan mulai diproses saat memori tersedia. Paket yang lebih besar menyediakan lebih banyak memori untuk server.",
  "error.agent.lowMemoryServer":
    "Memori server ini hampir habis. Pesan Anda masuk antrean dan mulai diproses saat memori tersedia.",
  "error.agent.workspaceOnlyToolMissing":
    "Izin Hanya ruang kerja memerlukan {tool}, tetapi OpenBot tidak menemukannya. Instal alat tersebut atau pilih Akses penuh di pengaturan agen.",
  "error.agent.codexSandboxUnavailable":
    "Izin Hanya ruang kerja memerlukan sandbox Codex. Codex tidak dapat memulainya di komputer ini sehingga perintah agen gagal. Pilih Tanya dulu atau Akses penuh di pengaturan agen.",
  "error.agent.codexSandboxFolderRefused":
    'Izin Hanya ruang kerja tidak dapat digunakan untuk folder "{folder}": Windows tidak mengizinkan Codex melindunginya. OpenBot mengecualikannya, jadi kirim pesanmu lagi. Agar agen dapat mengubah file di sana, pilih Tanya dulu atau Akses penuh di pengaturan agen.',
  "error.agent.codexSandboxFoldersFailed":
    "Izin Hanya ruang kerja tidak dapat menyiapkan folder agen ini sehingga perintahnya gagal. Di pengaturan agen, hapus folder yang tidak berada di disk komputer ini, atau pilih Tanya dulu atau Akses penuh.",
  "error.agent.codexSandboxLinkRefused":
    "Izin Hanya ruang kerja tidak dapat digunakan untuk salah satu folder agen ini karena jalurnya melewati tautan yang dapat diubah oleh agen dengan izin tersebut. Hapus tautan itu atau pilih Tanya dulu atau Akses penuh di pengaturan agen.",
  "error.agent.claudeSandboxUnavailable":
    "Izin Hanya ruang kerja memerlukan sandbox Claude. Claude tidak dapat memulainya di komputer ini: {reason}. Pilih Akses penuh atau penyedia lain di pengaturan agen.",
  "error.agent.claudeNoSandbox":
    "Claude tidak dapat menggunakan sandbox di komputer ini sehingga izin Hanya ruang kerja tidak berfungsi untuk Claude. Pilih Akses penuh atau penyedia lain di pengaturan agen.",
  "error.agent.claudeSandboxBlocked":
    "Izin Hanya ruang kerja memerlukan sandbox Claude. Claude tidak dapat memulainya di komputer ini sehingga perintah agen gagal. Pilih Akses penuh atau penyedia lain di pengaturan agen.",
  "error.agent.claudeModelRestricted":
    "Organisasi Anda tidak mengizinkan {requested}. Claude menggunakan {effective} sebagai gantinya.",
  "error.agent.claudeSkillsBlocked":
    "Pengaturan Claude organisasi Anda tidak mengizinkan agen ini memakai keahliannya di komputer ini. Agen tetap bisa mengobrol dan memakai alat lainnya.",
  "error.agent.screenCaptureOff":
    "Pengambilan tangkapan layar dinonaktifkan untuk agen ini. Pengguna dapat mengaktifkan Kendali Komputer di pengaturan agen.",
  "error.agent.screenCaptureUnavailable": "Tangkapan layar tidak tersedia di komputer ini.",
  "error.agent.screenCaptureShared":
    "Tangkapan layar tidak dapat diambil dalam percakapan Slack, Discord, atau Telegram karena orang lain menerima file percakapan tersebut.",
  "error.agent.screenCaptureDeclined": "Pengguna tidak mengizinkan tangkapan layar ini. Tidak ada gambar yang diambil.",
  "error.agent.creditMediaDeclined": "Pengguna tidak mengizinkan pembuatan ini. Tidak ada kredit yang digunakan.",
  "error.agent.creditMediaNotSaved": "File berhasil dibuat, tetapi OpenBot gagal menyimpannya di obrolan.",
  "error.agent.mcpServerDeclined": "Pengguna tidak mengizinkan perubahan server MCP ini. Tidak ada yang berubah.",
  "error.agent.mcpToolDeclined": "Pengguna tidak mengizinkan panggilan alat MCP ini. Alat tidak dijalankan.",
  "error.agent.mcpServerNotSaved": "Server MCP tidak merespons sehingga tidak disimpan. {error}",
  "error.agent.mcpServerKeysMove":
    "Server MCP {name} menyimpan kunci untuk servernya saat ini. Minta pengguna mengubah alamat, perintah, argumen, atau metode koneksinya di Marketplace > Aplikasi > {name}.",
  "error.agent.mcpServerHeadersNeedHttp":
    "Server MCP {name} menjalankan perintah lokal sehingga tidak menerima header. Minta pengguna memasukkan kuncinya di Marketplace > Aplikasi > {name}.",
  "error.agent.mcpServerHeadersNeedPerson":
    "Hanya pengguna OpenBot ini yang sedang mengobrol dengan Anda yang dapat memberikan kunci server MCP {name}. Minta pengguna memasukkannya di Marketplace > Aplikasi > {name}.",
  "error.agent.mcpServerBuiltIn":
    "{name} merupakan bagian dari OpenBot sehingga alat MCP tidak dapat menguji, mengaktifkan, menonaktifkan, atau menghapusnya. Pengguna mengaturnya di komputer yang menjalankan OpenBot. Koneksi GitHub ada di Marketplace > Aplikasi > GitHub, dan Kendali Komputer di Pengaturan > Kendali Komputer.",
  "error.agent.mcpServerUnknown":
    "Tidak ada server MCP bernama {name}. Panggil list_mcp_servers untuk melihat daftar nama.",
  "error.agent.screenCaptureWindowMissing":
    "Jendela itu tidak sedang terbuka. Panggil list_capture_sources untuk mendapatkan ID jendela saat ini.",
  "error.agent.screenCaptureDisplayMissing":
    "Layar itu tidak sedang terhubung. Panggil list_capture_sources untuk mendapatkan ID layar saat ini.",
  "error.agent.screenCaptureRegionOutside":
    "Area tersebut tidak berada dalam satu layar. Gunakan titik desktop di dalam batas satu layar dari list_capture_sources.",
  "error.agent.screenCapturePermissionMissing":
    "OpenBot tidak memiliki izin Perekaman Layar. Minta pengguna membuka Pengaturan Sistem > Privasi & Keamanan > Perekaman Layar & Audio Sistem, mengaktifkan OpenBot, lalu menutup dan membuka kembali OpenBot.",
  "error.agent.screenCaptureListPermission":
    "OpenBot belum memiliki izin Perekaman Layar sehingga tidak dapat menampilkan daftar jendela. Untuk mengambil tangkapan layar, panggil capture_screen dengan target screen. Pengguna menyetujui pengambilan gambar terlebih dahulu, lalu macOS dapat meminta izin tersebut.",
  "error.agent.screenCaptureEmptyWindows":
    "Windows memberikan gambar kosong. Minta pengguna membuka kunci komputer dan menutup konten yang dilindungi. Kebijakan organisasi juga dapat mencegah pengambilan tangkapan layar.",
  "error.agent.screenCaptureFailed": "Gagal mengambil tangkapan layar. Coba lagi.",
  "error.agent.screenCaptureDenied":
    "Desktop Anda tidak mengizinkan OpenBot mengambil tangkapan layar. Izinkan OpenBot mengambil tangkapan layar di pengaturan privasi desktop, lalu coba lagi.",
  "error.agent.screenCaptureMonitorUnknown":
    "OpenBot tidak dapat menentukan monitor mana yang diambil sistem. Sebagai gantinya, lampirkan tangkapan layar ke obrolan.",
  "error.agent.terminalNoAgent": "Folder agen ini tidak ada di komputer ini.",
  "error.agent.terminalFailed": "Terminal gagal dimulai.",
  "error.agent.retryUnavailable": "Giliran ini belum dapat dicoba lagi.",
  "error.agent.retryModelUnavailable": "Model ini belum tersedia untuk agen ini.",
  "error.agent.memorySourceAccount": "Masuk dahulu ke aplikasi memori untuk agen ini.",
} as const satisfies PartialTranslation<typeof source>;
