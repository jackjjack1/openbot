import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/backend";

export const messages = {
  "error.backend.eventsUnavailable": "Peristiwa tidak tersedia di host ini.",
  "error.backend.databaseIntegrity": "Database OpenBot gagal dalam pemeriksaan integritas.",
  "error.backend.creditsHoldAdminOnly":
    "Hanya pemilik atau admin server ini yang dapat mengizinkan agen menggunakan kredit.",
  "error.backend.creditsHoldShort": "Kredit belum cukup.",
  "error.backend.creditsHoldAgentsOff":
    "Agen di server ini tidak dapat menggunakan kredit. Minta pemilik atau admin server untuk mengaktifkannya.",
  "error.backend.webhookRouteLimit": "Satu host dapat memiliki maksimal {limit} rutinitas webhook.",
  "error.backend.webhookSettingsInvalid": "Periksa pengaturan webhook dan coba lagi.",
  "error.backend.webhookSenderSecretInvalid":
    "Tempelkan seluruh rahasia penandatanganan dari pengirim. Panjangnya 16 hingga 1024 karakter tanpa spasi.",
  "error.backend.webhookRouteUnavailable": "Rute webhook publik belum siap. Periksa koneksi host dan coba lagi.",
  "error.backend.webhookTestUnavailable":
    "Host belum dapat menerima peristiwa uji. Pastikan host sudah masuk, lalu coba lagi.",
  "error.backend.webhookTestFailed": "Peristiwa uji tidak sampai ke rutinitas. Coba lagi.",
  "error.backend.browserViewRemoteOnly": "Tampilan langsung browser hanya tersedia untuk host jarak jauh.",
  "error.backend.browserViewUnsupported": "Host jarak jauh ini tidak mendukung tampilan langsung browser.",
  "error.backend.browserViewLimit": "Terlalu banyak tampilan browser yang terbuka di host ini.",
  "error.backend.browserViewEnded": "Tampilan langsung halaman ini telah berakhir.",
  "error.backend.browserViewFailed": "Tampilan langsung halaman ini gagal.",
  "error.backend.windowTemporarilyUnavailable": "Jendela OpenBot untuk sementara tidak tersedia.",
  "error.backend.windowUnavailable": "Jendela OpenBot tidak tersedia.",
  "error.backend.sunshineApiHttp": "API Sunshine gagal dengan status HTTP {status}.",
  "error.backend.sunshinePortsUnavailable":
    "Gagal mencadangkan kelompok port Sunshine yang kosong untuk Desktop jarak jauh.",
  "error.backend.moonlightPortsUnavailable":
    "Gagal mencadangkan rentang port WebRTC Moonlight yang kosong untuk Desktop jarak jauh.",
  "error.backend.iceServerNoPort": "Server ICE Desktop jarak jauh tidak mendapatkan port.",
  "error.backend.remoteDesktopStoppedWhileStarting": "Runtime desktop jarak jauh dihentikan saat baru dimulai.",
  "error.backend.sunshineNotStarted": "Sunshine tidak dimulai pada kelompok port yang dicadangkan.",
  "error.backend.moonlightNoHost": "Moonlight belum dipasangkan dengan host lokal.",
  "error.backend.sunshineNoDesktop": "Sunshine tidak memublikasikan aplikasi Desktop.",
  "error.backend.sunshineAmbiguousPairing": "Sunshine mengembalikan permintaan pemasangan lokal yang ambigu.",
  "error.backend.sunshineNoPairingRequest": "Sunshine tidak menerima permintaan pemasangan lokal yang diharapkan.",
  "error.backend.moonlightPairingHttp": "Pemasangan Moonlight gagal dengan status HTTP {status}.",
  "error.backend.moonlightRejectedPairing": "Moonlight menolak pemasangan dengan Sunshine.",
  "error.backend.moonlightNoPin": "Moonlight tidak memberikan PIN pemasangan.",
  "error.backend.moonlightPairingIncomplete": "Pemasangan Moonlight tidak selesai.",
  "error.backend.moonlightWebNotEmbedded": "Versi Moonlight Web ini bukan versi yang disematkan di OpenBot.",
  "error.backend.moonlightEmptyResponse": "Moonlight memberikan respons kosong.",
  "error.backend.remoteDesktopTimeout": "Waktu permintaan desktop jarak jauh habis.",
  "error.backend.moonlightApiHttp": "API Moonlight gagal dengan status HTTP {status}.",
  "error.backend.sunshineExited": "Sunshine ditutup sebelum API HTTPS-nya di port {port} siap.",
  "error.backend.sunshineNoAnswer": "Sunshine tidak merespons.",
  "error.backend.sunshineTlsUnexpected": "Sunshine mengembalikan sertifikat TLS yang tidak sesuai.",
  "error.backend.moonlightWebExited": "Moonlight Web ditutup sebelum {url} siap.",
  "error.backend.moonlightWebNotReady": "Moonlight Web gagal disiapkan.",
  "error.backend.channelDeleteUnsupported": "Server ini tidak mendukung penghapusan saluran.",
  "error.backend.browserNavigateUnsupported":
    "Host jarak jauh ini tidak mendukung navigasi dari bilah alamat di tab yang sudah terbuka.",
  "error.backend.browserUserControlBusy": "Tab browser ini menunggu rahasia. Jawab permintaan rahasia terlebih dahulu.",
  "error.backend.browserTeachBusy":
    "Orang lain sedang mengendalikan tab browser ini. Coba lagi setelah orang tersebut selesai.",
  "error.backend.browserTeachUnavailable": "Tab browser ini tidak memiliki agen yang dapat mempelajari tugas.",
  "error.backend.browserTeachUnsupported": "Host jarak jauh ini tidak mendukung perekaman tugas.",
  "error.backend.browserUserControlUnsupported":
    "Host jarak jauh ini tidak mendukung pengambilalihan kendali tab browser.",
  "error.backend.browserSignInUnsupported": "Host jarak jauh ini tidak dapat menerima data masuk dari komputer ini.",
  "error.backend.browserSignInOpenFailed": "OpenBot gagal membuka jendela masuk.",
  "error.backend.browserSignInLoadFailed":
    "OpenBot gagal memuat halaman di jendela masuk. Periksa koneksi internet, lalu buka kembali jendela masuk.",
  "error.backend.browserSignInReadFailed": "OpenBot gagal membaca data masuk dari jendela.",
  "error.backend.browserSignInSitePrompt":
    "Situs ini meminta nama pengguna dan kata sandi tersendiri. OpenBot tidak dapat mengirim data masuk jenis ini dari komputer ini.",
  "error.backend.browserStopUnsupported": "Host jarak jauh ini tidak dapat menghentikan pemuatan halaman.",
  "error.backend.browserLocationFailed": "Gagal menetapkan lokasi untuk halaman ini.",
  "error.backend.browserPermissionsUnsupported": "Host jarak jauh ini tidak dapat menjawab permintaan lokasi.",
  "error.backend.browserLocationRequired": "Kirim lokasi perangkat untuk mengizinkan permintaan ini.",
  "error.backend.browserHttpSignInInactive":
    "Situs ini tidak lagi meminta Anda masuk. Muat ulang halaman untuk mencoba lagi.",
  "error.backend.browserHttpSignInUnsupported": "Host jarak jauh ini tidak dapat menerima data masuk situs.",
  "error.backend.browserElementNotesUnavailable": "Catatan pada elemen halaman tidak tersedia di tab atau host ini.",
  "error.backend.sharedDataLocalOnly": "Data bersama dikelola di komputer yang menjalankan agen ini.",
  "error.backend.browserUrlProtocol": "Hanya URL browser HTTP(S) yang diizinkan.",
  "error.backend.sunshineNotReady": "Sunshine gagal disiapkan.",
  "error.backend.sunshineNotReadyReason": "Sunshine gagal disiapkan. {reason}",
  "error.backend.channelLeadModelUnavailable": "Model pemimpin saluran tidak tersedia.",
  "error.backend.contextCompactionIneffective":
    "Pemadatan tidak memperkecil obrolan ini. Setelah dua kali dipadatkan, obrolan masih menggunakan {percent}% jendela konteks model sehingga OpenBot menghentikan pemadatan. Alat dan instruksi menggunakan sebagian besar jendela konteks. Nonaktifkan server MCP atau Kendali Komputer yang tidak dibutuhkan agen ini, atau pilih model dengan jendela konteks lebih besar. Lalu mulai obrolan baru.",
  "error.backend.contextCompactionStopped":
    "Pemadatan obrolan ini gagal dua kali berturut-turut sehingga OpenBot menghentikan pemadatan otomatis. Setiap percobaan mengirim seluruh obrolan ke model dan mengurangi kuota paket Anda. Pilih Padatkan sekarang untuk mencoba lagi, atau mulai obrolan baru.",
  "error.backend.contextCompactionRetrying":
    "Penyedia gagal memadatkan obrolan ini dan sedang mencoba lagi. Pesan baru di obrolan ini menunggu hingga pemadatan selesai. Jika tidak segera selesai, OpenBot akan menghentikan pemadatan dan mengirim pesan Anda.",
  "error.backend.contextCompactionFailed":
    "Gagal memadatkan obrolan ini. Obrolan tidak berubah. Pesan yang menunggu kini dikirim ke agen.",
  "error.backend.contextCompactionTimedOut":
    "Waktu pemadatan obrolan ini habis sehingga OpenBot menghentikannya. Obrolan tidak berubah. Pesan yang menunggu kini dikirim ke agen.",
  "error.backend.providerModelAtCapacity":
    "Kapasitas model sudah penuh. Penyedia akan mencoba lagi dalam beberapa menit. Untuk langsung melanjutkan, hentikan giliran dan pilih model lain.",
  "error.backend.providerRetrying":
    "Penyedia sudah {attempts} kali gagal memproses permintaan ini dan sedang mencoba lagi. Jika agen tidak melanjutkan, hentikan giliran.",
  "error.backend.providerRetryingNetwork":
    "Penyedia sudah {attempts} kali gagal memproses permintaan ini dan sedang mencoba lagi. Terakhir kali, koneksi ke penyedia gagal. Jika agen tidak melanjutkan, hentikan giliran.",
  "error.backend.providerRetryingTimeout":
    "Penyedia sudah {attempts} kali gagal memproses permintaan ini dan sedang mencoba lagi. Terakhir kali, penyedia tidak menjawab tepat waktu. Jika agen tidak melanjutkan, hentikan giliran.",
  "error.backend.providerRetryingRateLimited":
    "Penyedia sudah {attempts} kali gagal memproses permintaan ini dan sedang mencoba lagi. Penyedia sedang membatasi permintaan, jadi ini bisa memakan waktu beberapa menit. Untuk langsung melanjutkan, hentikan giliran dan pilih model lain.",
  "error.backend.providerRetryingServerError":
    "Penyedia sudah {attempts} kali gagal memproses permintaan ini dan sedang mencoba lagi. Terakhir kali, server penyedia sedang sibuk atau mengalami kesalahan. Jika agen tidak melanjutkan, hentikan giliran.",
  "error.backend.providerRetryingSignIn":
    "Penyedia sudah {attempts} kali gagal memproses permintaan ini dan sedang mencoba lagi. Terakhir kali, penyedia tidak menerima proses masuk. Jika agen tidak melanjutkan, hentikan giliran.",
  "error.backend.providerRetryingLargeContext":
    "Penyedia sudah {attempts} kali gagal memproses permintaan ini dan sedang mencoba lagi. Obrolan ini menggunakan {percent}% jendela konteks model. Jika agen tidak melanjutkan, hentikan giliran. OpenBot akan memadatkan obrolan sebelum pesan berikutnya.",
  "error.backend.sharedDataUnavailable": "Data bersama tidak tersedia.",
  "error.backend.shuttingDown": "OpenBot sedang ditutup.",
  "error.backend.channelUnconfirmedStart":
    "Awal penugasan di saluran ini belum dikonfirmasi. Periksa hasilnya sebelum menghapus saluran.",
  "error.backend.channelNotFound": "Saluran tidak ditemukan.",
  "error.backend.channelMemberUnavailable": "Salah satu anggota saluran tidak tersedia.",
  "error.backend.channelInstructionsTooLong":
    "Persingkat instruksi menjadi maksimal 2.000 karakter. Instruksi yang lebih panjang tidak disimpan.",
  "error.backend.channelWaitBeforeNewConversation":
    "Tunggu hingga pekerjaan di saluran ini berhenti, lalu mulai percakapan baru.",
  "error.backend.channelWaitBeforeCompact":
    "Tunggu hingga pekerjaan di saluran ini berhenti, lalu padatkan konteksnya.",
  "error.backend.channelWaitBeforeDeleteHistory":
    "Tunggu hingga pekerjaan di saluran ini berhenti, lalu hapus riwayatnya.",
  "error.backend.channelCompactUnavailable":
    "Belum ada anggota saluran ini yang dapat memadatkan konteksnya. Anggota harus menjawab di saluran terlebih dahulu dan penyedianya harus mendukung pemadatan.",
  "error.backend.channelCompactNoSession":
    "Anggota saluran ini belum memiliki percakapan yang dapat dipadatkan. Padatkan setelah ada anggota yang menjawab di saluran.",
  "error.backend.channelCompactNotSupported":
    "Tidak ada anggota saluran ini yang dapat memadatkan konteks atas permintaan. Anggota yang mendukung pemadatan akan memadatkan konteksnya secara otomatis saat hampir penuh.",
  "error.backend.channelCompactProviderUnavailable":
    "Penyedia anggota saluran sedang tidak berfungsi. Segarkan daftar penyedia, lalu coba padatkan saluran lagi.",
  "error.backend.channelArchived": "Pulihkan saluran ini sebelum mengirim pesan atau mengubah tugas.",
  "error.backend.channelArchiveRunning": "Hentikan pekerjaan yang sedang berjalan di saluran ini, lalu hapus saluran.",
  "error.backend.channelReferenceUnavailable": "Pesan saluran yang dirujuk tidak tersedia.",
  "error.backend.channelTaskNotFound": "Tugas saluran tidak ditemukan.",
  "error.backend.channelTaskComplete": "Tugas ini sudah selesai.",
  "error.backend.channelTaskNotStopped": "Hanya tugas yang dihentikan atau gagal yang dapat dibatalkan.",
  "error.backend.channelSelectAgent": "Pilih agen.",
  "error.backend.channelLeadRequired":
    "Pilih pemimpin saluran yang tersedia atau tugaskan pekerjaan ini kepada anggota.",
  "error.backend.channelRoutingTooLong":
    "Permintaan ini melebihi batas konteks perutean. Pilih anggota atau kirim permintaan yang lebih singkat.",
  "error.backend.channelTaskMemberRequired": "Pilih anggota untuk tugas ini.",
  "error.backend.channelPromptBlocked":
    "Codex memblokir permintaan sebelum tugas dimulai. Ubah permintaan ini atau alihkan tugas ke anggota lain.",
  "error.backend.channelTaskStopped": "Dihentikan. Lanjutkan tugas ini atau alihkan ke anggota lain.",
  "error.backend.channelSteerUnconfirmed":
    "Agen belum mengonfirmasi penerimaan pesan baru Anda. Periksa balasan terakhirnya, lalu lanjutkan tugas ini atau alihkan ke anggota lain.",
  "error.backend.channelRoutingUnreadable": "Pemimpin gagal meneruskan pesan ini. Alihkan ke salah satu anggota.",
  "error.backend.channelRoutingFailed": "Perutean gagal. Pilih anggota atau coba lagi.",
  "error.backend.channelLeadTimedOut": "Pemimpin saluran tidak merespons tepat waktu. Pilih anggota atau coba lagi.",
  "error.backend.channelLeadFailed": "Pemimpin saluran gagal meneruskan pesan ini. Pilih anggota atau coba lagi.",
  "error.backend.channelLeadBusy": "Model pemimpin sedang sibuk. Coba lagi dalam beberapa menit atau pilih anggota.",
  "error.backend.channelLeadOffline": "Koneksi ke model pemimpin terputus. Coba lagi atau pilih anggota.",
  "error.backend.channelLeadSignIn":
    "Sesi masuk pemimpin ke penyedia telah kedaluwarsa. Masuk lagi atau pilih anggota.",
  "error.backend.channelLeadModelGone":
    "Model pemimpin tidak tersedia. Pilih model lain untuk pemimpin atau pilih anggota.",
  "error.backend.channelLeadRefused":
    "Model pemimpin menolak permintaan ini. Pilih anggota atau pilih model lain untuk pemimpin.",
  "error.backend.channelLeadNotPermitted":
    "Penyedia pemimpin menolak akses untuk akun ini. Periksa akun atau pilih anggota.",
  "error.backend.channelLeadBilling":
    "Akun pemimpin tidak memiliki kredit atau paketnya tidak mencakup model ini. Periksa paket atau pilih anggota.",
  "error.backend.channelLeadUsageLimit":
    "Model pemimpin mencapai batas penggunaan. Pilih anggota atau pilih model lain untuk pemimpin.",
  "error.backend.channelLeadBlocked": "Penyedia pemimpin memblokir permintaan ini. Ubah permintaan atau pilih anggota.",
  "error.backend.channelLeadSafetyBlocked":
    "Model pemimpin memblokir permintaan ini karena aturan keamanannya. Pesan sebelumnya di saluran ini juga dapat menyebabkannya. Untuk melanjutkan, alihkan tugas ini ke anggota. Atau pilih Batalkan tugas, mulai percakapan baru di Pengaturan saluran, lalu kirim lagi permintaan dengan kata-kata lain.",
  "error.backend.channelLeadNoAnswer": "Model pemimpin tidak memberikan jawaban. Coba lagi atau pilih anggota.",
  "error.backend.channelLeadProviderError":
    "Terjadi kesalahan pada penyedia pemimpin. Coba lagi dalam beberapa menit atau pilih anggota.",
  "error.backend.channelLeadStopped": "Model pemimpin berhenti sebelum menjawab. Coba lagi atau pilih anggota.",
  "error.backend.channelRequestMemberRequired": "Pilih anggota untuk permintaan ini.",
  "error.backend.channelDeliveryNotCreated": "Pengiriman ke saluran tidak dibuat.",
  "error.backend.channelAssignmentStopped": "Penugasan di saluran ini telah dihentikan atau diganti.",
  "error.backend.channelAssigneeUnavailable": "Agen yang ditugaskan tidak tersedia.",
  "error.backend.channelAssigneeRemoved": "Anggota yang ditugaskan telah dihapus.",
  "error.backend.channelAssigneeReassign": "Anggota yang ditugaskan tidak tersedia. Alihkan tugas ini ke anggota lain.",
  "error.backend.channelAssignmentChanged": "Penugasan di saluran ini telah berubah.",
  "error.backend.channelMemberRequired": "Pilih anggota saluran ini yang tersedia.",
  "error.backend.memoryEssentialBudget":
    "Memori penting melebihi batas prompt. Atur salah satu entri agar dicari saat diperlukan, lalu coba lagi.",
  "error.backend.memorySelectionConflict": "Memori berubah. Muat ulang dan coba lagi.",
  "error.backend.memorySelectionUserControlled": "Pengguna mengatur pilihan memori ini. Pertahankan pilihan pengguna.",
  "error.backend.memorySearchQuery": "Masukkan satu atau beberapa kata pencarian, maksimal 256 karakter.",
  "error.backend.memoryOperationFailed": "Operasi memori gagal. Coba lagi.",
  "error.backend.memoryGone": "Memori ini sudah tidak ada.",
  "error.backend.routineGone": "Rutinitas ini sudah tidak ada.",
  "error.backend.routineCheckScriptInvalid": "Skrip pemeriksaan harus berupa nama file di folder scripts milik agen.",
  "error.backend.routineEndTimeInvalid": "Waktu selesai harus berupa tanggal dan waktu yang valid.",
  "error.backend.routineEndTimePassed": "Waktu selesai harus di masa mendatang.",
  "error.backend.routineRunGone": "Pelaksanaan rutinitas ini sudah tidak ada.",
  "error.backend.routineProviderFailures":
    "Permintaan ke penyedia gagal dalam tiga pelaksanaan terjadwal terakhir “{name}”. Jadwal masih aktif. Periksa riwayat pelaksanaan dan model agen.",
  "error.backend.routineRunFailedNoReason":
    "Pelaksanaan terhenti karena kesalahan tanpa keterangan penyebab. Buka pelaksanaan untuk melihat tindakan agen.",
  "error.backend.turnNotStarted": "Penyedia tidak memulai giliran ini.",
  "error.backend.turnStartUnconfirmed":
    "{provider} tidak mengonfirmasi tepat waktu bahwa pesan ini mulai diproses. OpenBot tidak mengirim ulang pesan agar pekerjaan tidak dijalankan dua kali. OpenBot menunggu hingga 5 menit agar agen mulai bekerja.",
  "error.backend.turnStartAbandoned": "Agen tidak mulai memproses pesan ini dalam 5 menit. Kirim ulang pesan.",
  "error.backend.routineResultConnectionOff": "Koneksi perpesanan ini dinonaktifkan atau dihapus. Pilih tempat lain.",
  "error.backend.routineResultNoDelivery": "Pelaksanaan ini tidak memiliki jawaban yang dapat dikirim ulang.",
  "error.backend.channelMemoryLimit": "Satu saluran dapat memiliki hingga {limit} memori.",
  "error.backend.channelRoutineLimit": "Satu saluran dapat memiliki maksimal {limit} rutinitas.",
  "error.backend.agentRoutineLimit": "Satu agen dapat memiliki maksimal {limit} rutinitas.",
  "error.backend.agentMemoryLimit": "Satu agen dapat memiliki hingga {limit} memori.",
  "error.backend.agentMemoryLimitReached":
    "Anda memiliki {saved} dari {limit} memori. Untuk menyediakan ruang, gabungkan teks dua memori yang terkait. Gunakan memoryId untuk memperbarui salah satunya dengan teks gabungan, lalu lupakan yang lain. Anda juga dapat melupakan memori yang sudah tidak benar. Lalu coba lagi.",
  "error.backend.agentMemoryArchivesLeastUsed":
    "Anda memiliki {saved} dari {limit} memori. Saat memori ini disimpan, memori yang paling lama tidak digunakan akan dipindahkan ke arsip. search_memories juga dapat menemukan dan memulihkan memori yang diarsipkan.",
  "error.backend.agentMemoryArchiveFull":
    "Agen ini memiliki {limit} memori dan tidak ada yang dapat dipindahkan ke arsip. Hapus atau arsipkan satu memori terlebih dahulu.",
  "error.backend.agentMemoryLimitExceeded":
    "Anda memiliki {saved} memori, sedangkan batasnya {limit}. Pengguna menetapkan batas yang lebih rendah dari jumlah memori tersimpan. Jangan melupakan memori untuk menyediakan ruang. Beri tahu pengguna bahwa memori ini tidak disimpan.",
  "error.backend.channelHistoryArriving": "Pesan bersama masih diterima. Lanjutkan setelah pesan diterima sepenuhnya.",
  "error.backend.channelHistoryLeadRequired": "Pilih pemimpin saluran untuk menyiapkan riwayat bersama.",
  "error.backend.channelHistoryInvalid": "Ringkasan riwayat tidak valid. Lanjutkan untuk mencoba lagi.",
  "error.backend.channelContextTooLong":
    "Penugasan ini melebihi batas konteks bersama. Kirim permintaan yang lebih singkat atau alihkan tugas.",
  "error.backend.draftAttachmentLimit": "Simpan maksimal {limit} lampiran draf.",
  "error.backend.recipientRequired": "Masukkan setidaknya satu penerima.",
  "error.backend.recipientLimit": "Satu pesan dapat memiliki maksimal {limit} penerima.",
  "error.backend.attachmentDraftGone": "Salah satu file lampiran sudah tidak tersedia. Hapus, lalu lampirkan lagi.",
  "error.backend.attachmentInQueueEdit": "Salah satu lampiran digunakan dalam pengeditan antrean.",
  "error.backend.messageEmpty": "Pesan tidak boleh kosong.",
  "error.backend.attachLimit": "Lampirkan maksimal {limit} file.",
  "error.backend.queuedMessageNotFound": "Pesan dalam antrean tidak ditemukan.",
  "error.backend.cancelQueuedOnly": "Hanya pesan dalam antrean yang dapat dibatalkan.",
  "error.backend.messageBeingEdited": "Pesan ini sedang diedit. Simpan atau batalkan perubahan terlebih dahulu.",
  "error.backend.queuedMessageUnavailable": "Pesan dalam antrean ini tidak lagi tersedia.",
  "error.backend.editedOnOtherDevice": "Pesan ini sedang diedit di perangkat lain.",
  "error.backend.editUnavailable": "Perubahan ini sudah tidak tersedia.",
  "error.backend.attachmentInOtherEdit": "Salah satu lampiran digunakan dalam pengeditan lain.",
  "error.backend.messageBeingSaved": "Pesan ini sedang disimpan. Coba lagi setelah selesai.",
  "error.backend.editQueuedOnly": "Hanya pesan dalam antrean yang dapat diedit.",
  "error.backend.attachmentNotInMessage": "Salah satu lampiran bukan milik pesan dalam antrean.",
  "error.backend.queueOrderStale": "Urutan antrean sudah berubah. Segarkan antrean dan coba lagi.",
  "error.backend.fileGone": "File tidak ada atau sudah dihapus.",
  "error.backend.managedAttachmentChanged": "Lampiran terkelola hilang atau telah berubah: {name}",
  "error.backend.mailboxStateCorrupt":
    "Data status kotak surat rusak atau berasal dari versi OpenBot yang lebih baru. OpenBot tidak akan menimpanya.",
  "error.backend.recipientDeleting": "Penerima sedang dihapus. Coba lagi setelah penghapusan selesai.",
  "error.backend.recipientHidden": "Agen ini disembunyikan. Pulihkan agen untuk mengirim pesan.",
  "error.backend.agentIdUnknown":
    "Tidak ada agen dengan ID {id}. Dapatkan ID dari openbot.list_agents, lalu coba lagi.",
  "error.backend.agentIdNear":
    "Tidak ada agen dengan ID {id}. Agen {name} memiliki ID {nearId} yang hampir sama. Jika itu agen yang Anda maksud, coba lagi dengan ID agen tersebut.",
  "error.backend.replyReferenceUnknown":
    "Tidak ada pesan dengan replyToMessageId {id}. Gunakan ID pesan yang Anda balas atau hilangkan replyToMessageId.",
  "error.backend.replyReferenceRequests": "Pesan dari penerima ini dalam giliran ini: {ids}.",
  "error.backend.attachBetween": "Lampirkan 1 hingga {limit} file.",
  "error.backend.attachmentNotFile": "Lampiran bukan file: {path}",
  "error.backend.generatedImageTooLarge": "Ukuran gambar yang dibuat melebihi batas 100 MB.",
  "error.backend.generatedVideoTooLarge": "Ukuran video yang dibuat melebihi batas 100 MB.",
  "error.backend.videoGenerationFailed": "Gagal membuat video.",
  "error.backend.videoGenerationNoVideo": "Proses pembuatan video tidak menghasilkan video.",
  "error.backend.videoGenerationInterrupted": "Pembuatan video terputus.",
  "error.backend.grokVideoNoQuota": "Akun Grok Anda tidak dapat membuat video. Gunakan kredit untuk membuat video.",
  "error.backend.attachmentNotRegularFile": "Hanya file biasa yang dapat dilampirkan: {name}",
  "error.backend.attachmentCopyFailed": "OpenBot gagal menyalin {name}.",
  "error.backend.routineNameRequired": "Masukkan nama rutinitas.",
  "error.backend.routineNameTooLong": "Nama rutinitas terlalu panjang.",
  "error.backend.routineInstructionRequired": "Masukkan instruksi rutinitas.",
  "error.backend.routineInstructionTooLong": "Instruksi rutinitas terlalu panjang.",
  "error.backend.routineScheduleInvalid": "Jadwal rutinitas tidak valid.",
  "error.backend.routineIntervalTooShort":
    "Interval rutinitas minimal {minutes} menit. Gunakan interval {minutes} menit atau lebih, atau jadwal harian, mingguan, atau cron.",
  "error.backend.routineIntervalTooShortFixed":
    "Interval rutinitas minimal {minutes} menit. Gunakan interval {minutes} menit atau lebih, atau waktu tetap.",
  "error.backend.routineCronTooOften": "Jadwal khusus hanya boleh berjalan maksimal sekali setiap {minutes} menit.",
  "error.backend.routineAnchorInvalid": "Titik awal interval rutinitas tidak valid.",
  "error.backend.routineNoOccurrence": "Tidak ada pelaksanaan yang dijadwalkan dalam lima tahun ke depan.",
  "error.backend.routineOncePassed":
    "Waktu rutinitas sekali jalan ini sudah lewat. Pilih tanggal atau waktu yang lebih akhir.",
  "error.backend.routineTimezoneInvalid": "Zona waktu rutinitas tidak valid.",
  "error.backend.routineCronFields": "Jadwal khusus harus menggunakan lima kolom cron.",
  "error.backend.routineCronValueInvalid": "Nilai {field} pada cron tidak valid.",
  "error.backend.routineCronFieldEmpty": "Kolom {field} pada cron kosong.",
  "error.backend.routineDeletionBusy": "Rutinitas lain untuk agen ini sedang dihapus.",
  "error.backend.routineWaitForAgent": "Tunggu hingga operasi agen selesai sebelum menjalankan rutinitas.",
  "error.backend.routineRunStarting": "Rutinitas ini masih dalam proses mulai. Coba lagi setelah gilirannya dimulai.",
  "error.backend.routineRunNoSession":
    "OpenBot tidak dapat menghentikan rutinitas yang sedang berjalan karena sesi penyedianya tidak tersedia.",
  "error.backend.interruptSelf": "Agen tidak dapat menghentikan dirinya sendiri.",
  "error.backend.interruptOtherWork":
    "Agen ini mengerjakan tugas yang tidak dimulai oleh pesan Anda. Hanya pengguna atau pengirim tugas itu yang dapat menghentikannya.",
  "error.backend.interruptSharedWork":
    "Dalam giliran ini, agen memproses pesan Anda serta pesan dari pengguna atau agen lain. Hanya pengguna yang dapat menghentikannya dengan memilih Hentikan agen di obrolan agen itu.",
  "error.backend.interruptStarting": "Agen ini masih memulai giliran. Coba lagi setelah giliran dimulai.",
  "error.backend.interruptStartingCancelled":
    "Permintaan Anda dalam antrean telah dibatalkan. Giliran masih dimulai. Untuk menghentikannya, coba lagi setelah giliran dimulai.",
  "error.backend.interruptNoSession":
    "OpenBot tidak dapat menghentikan agen ini karena sesi penyedianya tidak tersedia.",
  "error.backend.memoryTextRequired": "Masukkan teks memori.",
  "error.backend.memoryTextTooLong": "Teks memori terlalu panjang.",
  "error.backend.mcpServerGone": "Server MCP ini sudah tidak ada.",
  "error.backend.routineFlowLinkGone": "Koneksi ini sudah tidak ada.",
  "error.backend.routineFlowSameAgent": "Agen tidak dapat menyerahkan pekerjaan kepada dirinya sendiri.",
  "error.backend.routineFlowIntoOwner":
    "Rutinitas dimulai dengan agennya sendiri sehingga agen itu tidak dapat menerima pekerjaan dari agen lain.",
  "error.backend.routineFlowNotOnPath":
    "Agen ini belum menjadi bagian dari rutinitas. Hubungkan ke rutinitas terlebih dahulu.",
  "error.backend.routineFlowDuplicate": "Agen ini sudah saling terhubung di rutinitas ini.",
  "error.backend.routineFlowCycle": "Koneksi ini akan membentuk siklus.",
  "error.backend.routineFlowLinkLimit": "Satu rutinitas dapat memiliki maksimal {limit} koneksi.",
  "error.backend.agentWaitLimit":
    "Agen ini sudah memiliki {count} penantian aktif. Tutup satu penantian dengan openbot.close_wait sebelum membuka yang baru.",
  "error.backend.agentWaitGone": "Penantian ini tidak aktif. Agen telah menutupnya atau seseorang membatalkannya.",
  "error.backend.agentWaitNoRequest": "Penantian memerlukan pesan untuk melanjutkan. Giliran ini tidak memiliki pesan.",
  "error.backend.agentWaitOwnChatOnly":
    "Buka penantian di obrolan Anda sendiri atau di utas samping. Saluran atau percakapan di aplikasi perpesanan tidak dapat menunggu.",
  "error.backend.agentWaitNoteRequired": "Berikan catatan singkat tentang hal yang ditunggu.",
  "error.backend.agentWaitUnknownFields":
    "{fields}: bukan kolom openbot.await_event. Berikan hanya note, dan routineId jika perlu. OpenBot membuat waitId dan memberikannya di hasil.",
  "error.backend.agentWaitRoutineGone": "Agen ini tidak memiliki rutinitas dengan ID ini.",
  "error.backend.agentWaitNoRoutine":
    "Hanya pelaksanaan salah satu rutinitas Anda yang dapat mengaktifkan kembali tugas yang menunggu. Anda belum memiliki rutinitas. Buat rutinitas dengan openbot.create_routine, lalu buka penantian.",
  "error.backend.markUnreadRemoteUnsupported":
    "Menandai pesan sebagai belum dibaca hanya tersedia untuk agen di komputer ini.",
  "error.backend.messageDeleteUnsupported": "Server ini tidak mendukung penghapusan pesan.",
  "error.backend.messageDeleteNotFound": "Pesan ini tidak ada di obrolan.",
  "error.backend.messageDeleteBusy":
    "Pesan ini merupakan bagian dari giliran yang sedang berjalan. Hapus setelah giliran berakhir.",
  "error.backend.messageDeleteForbidden": "Anda hanya dapat menghapus pesan yang Anda kirim.",
  "error.backend.messagePinNotFound": "Pesan yang ingin disematkan tidak ada di obrolan ini.",
  "error.backend.messagePinLimit":
    "Sudah ada 50 pesan yang disematkan di obrolan ini. Lepas satu sematan sebelum menyematkan pesan lain.",
  "error.backend.routineFlowHandoffFailed": "Rutinitas gagal meneruskan pekerjaan ke agen ini.",
  "error.backend.mcpServerLimit": "OpenBot menyimpan hingga {limit} server MCP.",
  "error.backend.mcpServerNameTaken": "Server MCP bernama {name} sudah ada.",
  "error.backend.mcpServerInvalid": "OpenBot tidak dapat menyimpan konfigurasi server MCP ini.",
  "error.backend.mcpHeaderNameInvalid":
    "Nama header tidak boleh berisi spasi atau simbol seperti : ( ) /. Gunakan nama seperti Authorization, lalu masukkan kunci atau token di Nilai.",
  "error.backend.mcpServerNoAnswer": "Server tidak merespons dalam {seconds} detik.",
  "error.backend.mcpServerNoAnswerWithOutput": "Server tidak merespons dalam {seconds} detik. Pesan server: {detail}",
  "error.backend.mcpSignInNotAccepted": "Server tidak menerima data masuk tersebut.",
  "error.backend.mcpSignInGrantRefused":
    "Server tidak menerima data masuk. Masuk lagi. Jika masalah berlanjut, pastikan akun Anda berada di situs atau wilayah yang sama dengan aplikasi ini.",
  "error.backend.mcpSignInAccountRefused":
    "Server menolak akun yang Anda gunakan untuk masuk. Pastikan akun ini dapat menggunakan layanan tersebut. Untuk menggunakan akun lain, keluar lalu masuk lagi.",
  "error.backend.mcpSignInUnsavedAccountRefused":
    "Server menolak akun ini. Periksa apakah akun ini memiliki akses, atau ganti akun di browser Anda, lalu coba lagi.",
  "error.backend.mcpSignInClientRefused":
    "Server masuk menolak OpenBot saat menyelesaikan proses masuk. Masuk lagi agar OpenBot mendaftar ulang ke server.",
  "error.backend.googleSignInNeedsAccount":
    "Masuk ke akun OpenBot terlebih dahulu. OpenBot memerlukan akun ini untuk menyelesaikan proses masuk dengan Google.",
  "error.backend.googleSignInUnavailable": "OpenBot gagal menyelesaikan proses masuk dengan Google. Coba lagi nanti.",
  "error.backend.googleMcpDailyLimit":
    "{service} telah mencapai batas harian OpenBot untuk akun Google ini. Layanan dapat digunakan lagi besok.",
  "error.backend.googleMcpLimited": "Google membatasi penggunaan {service} untuk sementara. Coba lagi nanti.",
  "error.backend.googleAppsLimitReached":
    "{service} berhenti karena server ini mencapai batas kredit bulanan untuk aplikasi Google. Pemilik atau admin dapat mengubah batas di Pengaturan server > Aplikasi Google.",
  "error.backend.googleAppsNoCredits":
    "{service} berhenti karena server ini sudah memakai panggilan gratis aplikasi Google untuk bulan ini dan kreditnya tidak cukup untuk panggilan berikutnya. Panggilan gratis baru tersedia bulan depan. Pemilik atau admin dapat membeli kredit di Pengaturan server > Aplikasi Google.",
  "error.backend.googleAppsCreditsUnavailable":
    "OpenBot belum dapat memperoleh kredit untuk panggilan {service}. Coba lagi nanti.",
  "error.backend.googleAppsMonthlyLimit":
    "Jatah panggilan aplikasi Google berbayar server ini sudah habis bulan ini. Tambahkan kredit, lalu coba lagi.",
  "error.backend.googleCalendarWithheld":
    "Google menolak permintaan ini: aturan perlindungan data Google melindungi satu atau beberapa kalender atau acara di dalamnya. OpenBot tidak dapat mengubah aturan ini. Untuk membaca acara, coba lagi hanya dengan kalender utama atau rentang waktu yang lebih pendek.",
  "error.backend.mcpSignInAppRefused":
    "Server masuk tidak menerima aplikasi masuk server ini. Periksa ID klien dan rahasia klien aplikasi masuk, lalu masuk lagi.",
  "error.backend.mcpSignInAppSecretMissing":
    "Server masuk memerlukan rahasia klien. Masukkan rahasia klien di aplikasi masuk server ini, lalu masuk lagi.",
  "error.backend.mcpCommandNotFound": "Perintah tidak ditemukan: {command}",
  "error.backend.mcpPaperDesktopMissing":
    "OpenBot tidak dapat menemukan Paper. Instal Paper Desktop di komputer yang menjalankan OpenBot. Jalankan Paper Desktop, buka file, lalu hubungkan lagi. Atau hubungkan aplikasi Paper Cloud, yang berfungsi tanpa Paper Desktop.",
  "error.backend.mcpProviderLimit":
    "Jumlah server MCP yang dapat digunakan agen ini terbatas. Untuk menggunakan server ini, nonaktifkan server MCP yang tidak dibutuhkan agen.",
  "error.backend.mcpRegistrationRefused":
    "Server masuk belum menerima OpenBot sebagai aplikasi. Penyebabnya bukan akun Anda. Gunakan cara lain untuk terhubung, misalnya server MCP lokal.",
  "error.backend.mcpRegistrationUnavailable":
    "Server masuk tidak dapat mendaftarkan OpenBot sebagai aplikasi. Penyebabnya bukan akun Anda. Untuk terhubung, simpan server ini di Marketplace > Aplikasi, lalu tambahkan aplikasi masuk ke server.",
  "error.backend.mcpSignInAppNeeded":
    "Server masuk tidak dapat mendaftarkan OpenBot sebagai aplikasi. Penyebabnya bukan akun Anda. Untuk terhubung, buka server ini di Marketplace > Aplikasi, klik Uji koneksi, lalu tambahkan aplikasi masuk.",
  "error.backend.mcpSignInAbandonedGeneric": "Proses masuk ditinggalkan.",
  "error.backend.mcpSignInForgotten": "Data masuk MCP dilupakan saat proses masuk masih berlangsung.",
  "error.backend.mcpSignInAbandoned": "Proses masuk MCP ditinggalkan.",
  "error.backend.mcpSignInNoBrowser": "Proses masuk MCP ini tidak dapat membuka browser.",
  "error.backend.mcpSignInNotWebPage": "Alamat masuk bukan halaman web.",
  "error.backend.mcpSignInRequired": "Server ini meminta Anda masuk. Pilih Masuk untuk melanjutkan di browser.",
  "error.backend.mcpSignInOnHost":
    "Server ini meminta Anda masuk. Masuk ke server ini melalui OpenBot di komputer host.",
  "error.backend.mcpSignInRenewalUnreached":
    "OpenBot tidak dapat memperbarui sesi masuk ke server ini sekarang karena layanan masuknya tidak menjawab. Anda masih masuk. Coba lagi dalam beberapa menit.",
  "error.backend.mcpSignInNeedsHttps":
    "Server ini meminta Anda masuk dan OpenBot hanya dapat masuk melalui https. Ubah URL menjadi {url}.",
  "error.backend.mcpSignInOtherAddress":
    "Server ini hanya menerima proses masuk di {url}. Ubah URL ke alamat ini, lalu masuk lagi.",
  "error.backend.mcpSignInCancelled": "Proses masuk dibatalkan.",
  "error.backend.mcpSignInTimedOut": "Proses masuk di browser belum selesai.",
  "error.backend.mcpSignInRefused": "Halaman masuk menolak akses. Masuk lagi.",
  "error.backend.mcpSignInResponseTimedOut": "Respons masuk tidak tiba tepat waktu.",
  "error.backend.mcpSignInMetadataUnreadable":
    "OpenBot gagal membaca informasi masuk server ini. Periksa alamat server dan coba lagi.",
  "error.backend.mcpSignInAnswerUnreadable":
    "Server masuk mengirim respons yang tidak dapat dibaca OpenBot. Jika layanan menyediakan kunci API atau token, tambahkan ke pengaturan server ini, lalu uji koneksi lagi.",
  "error.backend.mcpServerExited":
    "Server berhenti sebelum merespons. Jalankan perintah di terminal untuk melihat kesalahannya.",
  "error.backend.mcpServerExitedWithOutput": "Server berhenti sebelum merespons. Pesan server: {detail}",
  "error.backend.mcpServerExitedWithCode":
    "Server berhenti dengan kode keluar {code} sebelum merespons. Pesan server: {detail}",
  "error.backend.mcpServerExitedSilentlyWithCode":
    "Server berhenti dengan kode keluar {code} sebelum merespons dan tidak menulis teks kesalahan. OpenBot menjalankannya dengan lebih sedikit variabel lingkungan daripada terminal, dan tidak di folder terminal. Jika server memerlukan variabel, seperti kunci API, tambahkan nama variabel di Variabel lingkungan yang diteruskan: server lalu mendapat nilainya dari komputer yang menjalankan OpenBot. Jika server membaca file dari sebuah folder, atur Direktori kerja ke folder tersebut: maka hanya agen Claude dan Codex yang mendapat server ini.",
  "error.backend.mcpServerDownloadFailed":
    "Server gagal dimulai karena unduhan gagal. Periksa koneksi internet, lalu coba lagi.",
  "error.backend.mcpServerFailedToStart": "Server gagal dimulai: {reason}",
  "error.backend.mcpServerProgramMissing":
    "OpenBot gagal memulai server MCP {name} karena programnya belum terinstal di komputer yang menjalankan OpenBot. Instal aplikasi yang menyediakan {name} di komputer itu, atau nonaktifkan {name} di Marketplace > Aplikasi.",
  "error.backend.mcpServerToolNameUnsupported":
    "{provider} tidak dapat menggunakan server MCP {name} karena tidak menerima nama alat {tool}. Penyedia lain tetap dapat menggunakan {name}.",
  "error.backend.mcpServerToolSchemaUnsupported":
    "{provider} tidak dapat menggunakan server MCP {name} karena format masukan alat {tool} tidak didukung oleh {provider}. Agen {provider} bekerja tanpa {name}. Agen dengan penyedia lain tetap dapat menggunakannya.",
  "error.backend.mcpServerToolCheckPending":
    "Agen {provider} tidak menggunakan server MCP {name} di obrolan ini karena {name} tidak mengirim daftar alatnya tepat waktu. Obrolan berikutnya dapat menggunakan {name} setelah OpenBot memeriksa alatnya.",
  "error.backend.mcpServerStartAbandoned":
    "{provider} berhenti menunggu sebelum server dimulai sehingga agennya tidak mendapatkan alat server ini.",
  "error.backend.mcpServerStoppedDuringCall": "Server MCP berhenti sebelum menjawab panggilan ini.",
  "error.backend.mcpToolSchemaRefused":
    "Format masukan alat {tool} tidak dapat dibaca penyedia ini. Agen dengan penyedia lain tetap mendapatkan akses ke server.",
  "error.backend.mcpServerToolFormatRefusedByModel":
    "Model agen OpenCode tidak dapat membaca format masukan alat {tool} dari {name} sehingga agen bekerja tanpa {name} di obrolan itu. Untuk menggunakan {name}, pilih model lain dan mulai obrolan baru.",
  "error.backend.mcpServerSignInForProvider":
    "{provider} gagal menggunakan server MCP {name} karena server meminta Anda masuk. Buka {name} di Marketplace > Aplikasi, lalu pilih Masuk.",
  "error.backend.mcpServerKeyForProvider":
    "{provider} gagal menggunakan server MCP {name} karena server meminta kunci. Buka {name} di Marketplace > Aplikasi, pilih Edit, lalu masukkan kunci yang benar di bagian Header.",
  "error.backend.mcpServerFailedForProvider":
    "{provider} gagal memulai server MCP {name}. Buka {name} di Marketplace > Aplikasi, lalu pilih Uji koneksi untuk melihat penyebabnya.",
  "error.backend.mcpServerFailedInProvider":
    "{provider} gagal memulai server MCP {name}. Alatnya tidak tersedia bagi {provider}. Karena {provider} memulai server sendiri, uji koneksi di OpenBot bisa saja berhasil. Mulai obrolan baru untuk mencoba lagi.",
  "error.backend.mcpServerTimedOutInProvider":
    "{provider} gagal memulai server MCP {name} karena server tidak merespons tepat waktu. Mulai obrolan baru untuk mencoba lagi.",
  "error.backend.mcpServerUnavailableInProvider":
    "{provider} gagal memulai server MCP {name} karena server sedang tidak tersedia. Tunggu beberapa menit, lalu mulai obrolan baru untuk mencoba lagi.",
  "error.backend.mcpServerUnreachableInProvider":
    "{provider} gagal menghubungi server MCP {name}. Buka {name} di Marketplace > Aplikasi, lalu pastikan alamatnya benar dan server berjalan. Mulai obrolan baru untuk mencoba lagi.",
  "error.backend.githubToolsNotStarted":
    "{provider} gagal mendapatkan alat GitHub karena GitHub tidak merespons. Buka GitHub di Marketplace > Aplikasi dan hubungkan kembali jika diminta. Lalu mulai obrolan baru untuk mencoba lagi.",
  "error.backend.computerUseNotStarted":
    "{provider} gagal memulai Kendali Komputer sehingga agen belum dapat menggunakan aplikasi lain. Mulai obrolan baru untuk mencoba lagi. Jika gagal lagi, mulai ulang OpenBot dan periksa konfigurasi di Pengaturan > Kendali Komputer.",
  "error.backend.mcpAppReconnect":
    "{name} di ChatGPT meminta Anda masuk lagi. Hubungkan kembali {name} di ChatGPT, lalu tanya agen lagi.",
  "error.backend.mcpAppAutoReview":
    "Aplikasi ChatGPT ini tidak berjalan jika agen menggunakan izin Tanya dulu atau Akses penuh. Aplikasi memerlukan peninjauan persetujuan otomatis Codex yang belum didukung OpenBot. Coba pilih Hanya ruang kerja untuk Akses di pengaturan agen, lalu tanya agen lagi.",
  "error.backend.mcpServerSignInPage":
    "Server MCP {name} meminta Anda masuk di halaman web. OpenBot tidak membuka halaman ini atas permintaan server sehingga permintaan ditolak. Buka {name} di Marketplace > Aplikasi dan masuk, lalu tanya agen lagi.",
  "error.backend.mcpServerRequestDeclined":
    "Server MCP {name} meminta sesuatu yang tidak dapat ditampilkan OpenBot sehingga OpenBot menolaknya.",
  "error.backend.mcpRequestDeclined":
    "Salah satu server MCP meminta sesuatu yang tidak dapat ditampilkan OpenBot sehingga OpenBot menolaknya.",
  "error.backend.mcpOAuthProxyUnavailable":
    "OpenBot gagal memulai koneksi masuk lokal untuk server ini. Mulai ulang OpenBot, lalu coba lagi.",
  "error.backend.mcpOAuthSignInNeeded":
    "Sesi masuk ke server MCP ini telah berakhir. Pengguna harus masuk lagi ke server melalui OpenBot.",
  "error.backend.mcpOAuthRenewalFailed":
    "OpenBot tidak dapat memperbarui sesi masuk ke server MCP ini sekarang. Sesi masuk tetap disimpan, dan permintaan berikutnya akan mencoba lagi. Jika kesalahan ini terus terjadi, pengguna dapat keluar dari server di OpenBot lalu masuk lagi.",
  "error.backend.mcpOAuthRequestRefused":
    "Server MCP menolak permintaan ini, tetapi sesi masuknya masih aktif. Akun mungkin tidak dapat menggunakan alat ini atau izin yang diberikan saat masuk belum lengkap. Pengguna dapat memeriksa paket dan akses akun di layanan tersebut atau masuk lagi ke server melalui OpenBot dan mengizinkan semua akses yang diminta.",
  "error.backend.mcpOAuthScopeNeeded":
    "Server MCP memerlukan akses lebih dari yang diberikan saat masuk untuk memproses permintaan ini. Sesi masuk tetap disimpan untuk alat lain. Pengguna harus masuk lagi ke server melalui OpenBot dan mengizinkan akses yang diminta.",
  "error.backend.mcpApprovalDeclined":
    "Pengguna tidak menyetujui tindakan ini di OpenBot sehingga aplikasi tidak menjalankannya. Jangan coba lagi kecuali jika pengguna memintanya.",
  "error.backend.mcpApprovalClosed":
    "Permintaan persetujuan tindakan ini ditutup sebelum pengguna menjawab sehingga aplikasi tidak menjalankannya. Tanyakan kepada pengguna sebelum mencoba lagi.",
  "error.backend.mcpApprovalNobodyAnswers":
    "Aplikasi ini meminta persetujuan pengguna untuk tindakan ini, tetapi tidak ada yang dapat menjawab permintaan persetujuan di percakapan ini. Ini dapat terjadi di percakapan aplikasi obrolan atau jika OpenBot tidak mengetahui asal panggilan. Aplikasi tidak menjalankan tindakan ini. Minta pengguna melakukannya di obrolan OpenBot atau langsung di aplikasi tersebut.",
  "error.backend.mcpOAuthScopeUnavailable":
    "Server MCP memerlukan akses lebih untuk permintaan ini daripada yang dapat diberikan oleh proses masuk Google OpenBot. Sesi masuk tetap disimpan untuk alat lain, dan masuk lagi tidak dapat memberikan akses ini. Pengguna dapat melakukan tindakan ini di aplikasi itu sendiri, misalnya di halaman webnya, atau menyimpan aplikasi masuk sendiri untuk server ini di OpenBot.",
  "error.backend.mcpApprovalUnavailable":
    "Aplikasi ini meminta persetujuan pengguna untuk tindakan ini, tetapi agen belum dapat menampilkan permintaan persetujuan. Tidak ada perubahan. Pengguna dapat melakukan tindakan ini langsung di aplikasi, misalnya di halaman webnya.",
  "error.backend.mcpServerUnreachable": "OpenBot gagal menghubungi server. Periksa URL dan jaringan Anda.",
  "error.backend.mcpServerCertificateUntrusted":
    "OpenBot tidak memercayai sertifikat keamanan server ini. Pastikan komputer yang menjalankan OpenBot memercayainya. Jika Anda baru memercayai sertifikat setelah OpenBot dimulai, tutup OpenBot di komputer itu dan buka kembali.",
  "error.backend.mcpLocalServerOff":
    "Tidak ada server yang merespons di {address} pada komputer ini. Mulai server atau aktifkan di aplikasi yang menjalankannya, lalu coba lagi.",
  "error.backend.mcpServerBlocked":
    "Komputer ini memblokir koneksi ke server. Periksa firewall atau perangkat lunak keamanan, lalu coba lagi.",
  "error.backend.mcpServerIncompatible":
    "Ada respons dari alamat ini, tetapi bukan dari server MCP melalui Streamable HTTP. Periksa URL dan perbarui aplikasi yang menjalankan server.",
  "error.backend.mcpServerKeyNotAccepted": "Server tidak menerima kunci API. Periksa kunci, lalu coba lagi.",
  "error.backend.mcpRemoteBridge":
    "{reason} Perintah ini menjalankan penghubung mcp-remote. Pilih Streamable HTTP dengan URL {url} agar OpenBot menangani proses masuk Anda.",
  "error.backend.oauthNotHttps": "Endpoint OAuth {origin} tidak menggunakan https sehingga kredensial tidak dikirim.",
  "error.backend.oauthTooManyRedirects": "Endpoint OAuth terlalu sering mengalihkan permintaan.",
  "error.backend.oauthRedirectOrigin":
    "Endpoint OAuth mengalihkan permintaan ke {origin} sehingga kredensial tidak diteruskan.",
  "error.backend.oauthTimedOut": "Endpoint OAuth {origin} tidak merespons tepat waktu.",
  "error.backend.oauthResponseTooLarge": "Endpoint OAuth {origin} mengirim respons yang terlalu besar.",
  "error.backend.oauthResponseUnreadable": "Respons dari endpoint OAuth {origin} tidak dapat dibaca.",
  "error.backend.mcpOAuthPrivateEndpoint":
    "Endpoint OAuth {origin} berada di jaringan pribadi, sedangkan server MCP bersifat publik. Kredensial tidak dikirim.",
  "error.backend.sidebarSectionLimit": "Satu server dapat memiliki hingga {limit} bagian di bilah sisi.",
  "error.backend.sectionNameRequired": "Masukkan nama bagian.",
  "error.backend.sectionNameTooLong": "Nama bagian terlalu panjang.",
  "error.backend.sidebarFolderTooDeep": "Kedalaman folder maksimal tiga tingkat.",
  "error.backend.sidebarFolderMoveInvalid": "Folder ini tidak dapat dipindahkan ke sana.",
  "error.backend.libraryFolderName": "Nama folder harus terdiri dari 1 hingga {limit} karakter.",
  "error.backend.libraryFolderLimit": "Satu server dapat memiliki hingga {limit} folder Pustaka.",
  "error.backend.libraryFolderFileLimit": "Terlalu banyak file di folder Pustaka.",
  "error.backend.libraryFolderTooDeep": "Kedalaman folder Pustaka maksimal {limit} tingkat.",
  "error.backend.libraryFolderGone": "Folder tidak ada atau sudah dihapus.",
  "error.backend.libraryFolderOtherAgent": "File hanya dapat dipindahkan ke folder milik agennya.",
  "error.backend.libraryFolderMoveInvalid": "Folder ini tidak dapat ditempatkan di sana.",
  "error.backend.dashboardCardLimit": "Dasbor hanya dapat memuat {limit} kartu.",
  "error.backend.dashboardCardGone": "Kartu tidak ada atau sudah dihapus.",
  "error.backend.customWidgetLimit": "Server ini hanya dapat memuat {limit} widget Layar Utama.",
  "error.backend.customWidgetGone": "Widget tidak ada atau sudah dihapus.",
  "error.backend.customWidgetPictureGone": "Gambar widget tidak ada atau sudah diganti.",
  "error.backend.dashboardCardSize": "Kartu tidak dapat menggunakan ukuran ini.",
  "error.backend.dashboardChart": "Bagan pada kartu tidak valid.",
  "error.backend.dashboardContent": "Judul atau isi kartu kosong atau terlalu panjang.",
  "error.backend.dashboardRefresh": "Pembaruan otomatis memerlukan perintah dan interval antara 10 detik dan 1 hari.",
  "error.backend.dashboardPageLimit": "Dasbor hanya dapat memuat {limit} halaman.",
  "error.backend.dashboardPageGone": "Halaman tidak ada atau sudah dihapus.",
  "error.backend.dashboardPagePublishUnavailable": "Masuk ke OpenBot untuk memublikasikan halaman.",
  "error.backend.dashboardPageContent":
    "Judul atau teks halaman kosong atau terlalu panjang, atau sumber atau rutinitasnya tidak valid.",
  "error.backend.dashboardPageMasked":
    "OpenBot menyembunyikan rahasia saat menampilkan halaman. Sebagian teks {field} di baris {line}, karakter {column} akan disembunyikan. Kata sandi, PIN, atau kunci tersimpan mungkin merupakan bagian dari kata atau warna di sana. Mungkin juga ada kolom dengan nama rahasia seperti key. Ubah bagian itu, lalu tulis ulang halaman.",
  "error.backend.workflowFolderLimit": "Satu server dapat memiliki hingga {limit} folder alur kerja.",
  "error.backend.workflowFolderPlacementLimit": "Terlalu banyak alur kerja di dalam folder.",
  "error.backend.sectionNameDuplicate": "Nama bagian harus unik.",
  "error.backend.directMessageRequired": "Tulis pesan terlebih dahulu.",
  "error.backend.directMessageTooLong": "Panjang pesan langsung maksimal {limit} karakter.",
  "error.backend.directMessageSelf": "Anda tidak dapat mengirim pesan langsung kepada diri sendiri.",
  "error.backend.readBoundaryUnavailable": "Batas pesan yang sudah dibaca tidak lagi tersedia.",
  "error.backend.sharedFileOutside": "File bersama harus berada di dalam direktori bersama.",
  "error.backend.sharedPathIsFolder": "Jalur bersama mengarah ke folder, bukan file.",
  "error.backend.pathIsFolder":
    "Tautan ini mengarah ke folder, bukan file. Minta agen memberikan tautan ke file di dalam folder.",
  "error.backend.spreadsheetTooLarge": "Buku kerja ini terlalu besar untuk diedit di sini. Buka di aplikasi lain.",
  "error.backend.spreadsheetSheetMissing": "Lembar ini sudah tidak ada di buku kerja. Buka kembali file.",
  "error.backend.spreadsheetEditFailed": "OpenBot gagal mengubah buku kerja ini.",
  "error.backend.sharedPathNotFile": "Jalur bersama tidak mengarah ke file.",
  "error.backend.workspaceFileOutside": "File ruang kerja harus berada di dalam ruang kerja agen.",
  "error.backend.workspacePathNotFile": "Jalur ruang kerja tidak mengarah ke file.",
  "error.backend.workspacePathNotDirectory": "Jalur ruang kerja tidak mengarah ke folder.",
  "error.backend.workspacePathMissing": "Tidak ada apa pun di {path} dalam ruang kerja agen {root}.",
  "error.backend.workspacePathMissingForMember": "Tidak ada apa pun di {path} dalam ruang kerja agen.",
  "error.backend.useChannelTaskControls": "Gunakan kontrol tugas saluran untuk penugasan ini.",
  "error.backend.editFinished": "Pengeditan ini sudah selesai.",
  "error.backend.editCancelled": "Pengeditan ini dibatalkan sehingga teks asli pesan dipertahankan.",
  "error.backend.editSaved": "Perubahan ini sudah disimpan.",
  "error.backend.editSavedDifferent":
    "Perubahan ini sudah disimpan dengan isi yang berbeda. Perubahan Anda tidak tersimpan.",
  "error.backend.useChannelTaskControlsWork": "Gunakan kontrol tugas saluran untuk pekerjaan di saluran.",
  "error.backend.steerTurnChanged": "Giliran aktif berubah sebelum pesan ini dapat digunakan untuk mengarahkan agen.",
  "error.backend.steerUnsupported":
    "Penyedia ini tidak dapat mengubah arahan pada giliran yang sedang berjalan. Pesan Anda tetap dalam antrean.",
  "error.backend.steerRoutineRun":
    "Rutinitas sedang berjalan. Pesan Anda tetap dalam antrean dan mulai diproses setelah rutinitas selesai.",
  "error.backend.steerQueuedOnly": "Hanya pesan dalam antrean yang dapat digunakan untuk mengarahkan agen.",
  "error.backend.promptInactive": "Prompt ini sudah tidak aktif.",
  "error.backend.promptAnswerMismatch": "Salah satu jawaban tidak sesuai dengan pertanyaan yang aktif.",
  "error.backend.promptChoiceOnly": "Pertanyaan ini hanya menerima pilihan yang tercantum. Jawab dengan salah satunya.",
  "error.backend.uiBlockAnswerInvalid": "Jawaban ini tidak sesuai dengan blok agen.",
  "error.backend.uiBlockActionNotAllowed": "Hanya pemilik server atau admin yang dapat memilih tindakan ini.",
  "error.backend.approvalInactive": "Permintaan persetujuan ini sudah tidak aktif.",
  "error.backend.approvalOwnerOnly": "Hanya pemilik server yang dapat menyetujui tindakan ini.",
  "error.backend.feedbackNeedsPhone":
    "Hanya aplikasi OpenBot di ponsel yang dapat mengirim laporan ini karena aplikasi menambahkan versi dan log dukungan ponsel. Buka obrolan ini di ponsel. Jika Anda melihat pesan ini di sana, perbarui aplikasi ponsel.",
  "error.backend.takeoverInactive": "Pengambilalihan browser ini sudah tidak aktif.",
  "error.backend.authSubmitting": "Pengiriman data autentikasi sedang berlangsung.",
  "error.backend.apiKeyListFailed": "OpenBot gagal membaca kunci API yang tersimpan.",
  "error.backend.apiKeySaveFailed": "OpenBot gagal menyimpan kunci API. Coba lagi.",
  "error.backend.apiKeySaving": "Kunci API sedang disimpan.",
  "error.backend.apiKeyAnswerUnreadable":
    "OpenBot gagal membaca kunci API. Masukkan kunci dengan panjang maksimal 8.000 karakter dan pilih siapa yang dapat menggunakannya.",
  "error.backend.vaultItemSaving": "Item Brankas sedang disimpan.",
  "error.backend.authRequestInactive": "Permintaan autentikasi aman ini sudah tidak aktif.",
  "error.backend.secureAuthUnavailable": "Autentikasi aman tidak tersedia.",
  "error.backend.browserUrlRequired": "Masukkan URL browser.",
  "error.backend.browserUrlTooLong": "URL browser terlalu panjang.",
  "error.backend.browserTabLimit": "Browser dapat membuka hingga {limit} tab.",
  "error.backend.browserProfileMissing":
    "Profil browser agen ini sudah tidak ada. Pilih profil lain di pengaturan agen.",
  "error.backend.browserProfileNotFound": "Profil browser ini sudah tidak ada.",
  "error.backend.browserProfileNameTaken": "Profil browser dengan nama ini sudah ada.",
  "error.backend.browserSessionInUse": "Salah satu tab masih menggunakan sesi browser ini. Coba lagi.",
  "error.backend.browserProfileLimit": "Anda dapat memiliki hingga {limit} profil browser.",
  "error.backend.browserProxyNotFound": "Proksi ini sudah tidak ada.",
  "error.backend.browserProxyAddressInvalid":
    "Ketik alamat proksi seperti socks5://host:1080 atau http://user:password@host:3128.",
  "error.backend.browserProxyLimit": "Anda dapat memiliki hingga {limit} proksi.",
  "error.backend.browserProxyTaken": "Proksi dengan alamat ini sudah ada.",
  "error.backend.browserProxyChanged": "Proksi ini berubah setelah Anda membukanya. Periksa kembali, lalu coba lagi.",
  "error.backend.browserProxyUnreachable": "Proksi {name} tidak merespons sehingga halaman tidak terbuka.",
  "error.backend.browserProxySignInRefused": "Proksi {name} menolak data masuk sehingga halaman tidak terbuka.",
  "error.backend.browserSystemProxyFailed":
    "Proksi di pengaturan komputer yang menjalankan OpenBot tidak merespons atau menolak koneksi sehingga halaman tidak terbuka. Periksa pengaturan proksi komputer itu.",
  "error.backend.browserSystemProxyOrSiteClosed":
    "Situs atau proksi di pengaturan komputer yang menjalankan OpenBot menutup koneksi tanpa merespons sehingga halaman tidak terbuka. Jika tidak ada situs yang dapat dibuka, periksa pengaturan proksi komputer itu.",
  "error.backend.browserProfileProxyOrSiteClosed":
    "Situs atau proksi profil browser ini menutup koneksi tanpa merespons sehingga halaman tidak terbuka. Jika tidak ada situs yang dapat dibuka, periksa proksi profil.",
  "error.backend.browserProxyComputerUnreachable":
    "Komputer yang digunakan profil ini tidak merespons sehingga halaman tidak terbuka.",
  "error.backend.browserProxyMemberComputerOffline":
    "Komputer milik {name} sedang offline sehingga halaman tidak terbuka. Buka OpenBot di komputer itu. Pemilik atau admin juga dapat mengubah proksi profil browser ini menjadi Otomatis.",
  "error.backend.browserProxyComputerOffline":
    "Komputer yang digunakan profil ini sedang offline sehingga halaman tidak terbuka. Buka OpenBot di komputer itu. Pemilik atau admin juga dapat mengubah proksi profil browser ini menjadi Otomatis.",
  "error.backend.browserProxyComputerSiteNotFound":
    "Komputer yang digunakan profil ini tidak dapat menemukan situs ini sehingga halaman tidak terbuka. Periksa alamatnya. Jika tidak ada situs yang dapat dibuka, periksa koneksi internet komputer itu.",
  "error.backend.browserProxyComputerSiteNoAnswer":
    "Situs ini tidak merespons komputer yang digunakan profil ini sehingga halaman tidak terbuka. Coba lagi nanti. Jika tidak ada situs yang dapat dibuka, periksa koneksi internet komputer itu.",
  "error.backend.browserProxyComputerLocalAddress":
    "Komputer yang digunakan profil ini hanya membuka situs publik. Halaman tidak terbuka karena komputer tidak membuka alamat di jaringan lokal.",
  "error.backend.browserCertificateUntrusted":
    "Sertifikat keamanan situs ini tidak tepercaya sehingga halaman tidak terbuka.",
  "error.backend.browserLowMemory":
    "Memori server ini hampir habis sehingga browser tidak dapat membuka tab lain. Tutup satu tab atau tunggu hingga agen lain selesai.",
  "error.backend.browserNoMemory":
    "Memori server ini hampir habis sehingga browser belum dapat membuka tab. Tunggu hingga agen lain selesai, lalu coba lagi.",
  "error.backend.browserOpenFailed": "Gagal membuka {url}: {reason}",
  "error.backend.popupSecureInput":
    "Pop-up diblokir selama proses input aman. Selesaikan atau batalkan input aman, lalu coba lagi dari halaman.",
  "error.backend.popupUnsupportedType":
    "Jenis pop-up ini tidak didukung. Gunakan tautan biasa atau tombol masuk di halaman.",
  "error.backend.popupUnsupportedAddress":
    "Pop-up ini menggunakan alamat yang tidak didukung. Gunakan opsi masuk HTTP atau HTTPS di halaman.",
  "error.backend.popupTabLimit": "Jumlah tab browser mencapai batas. Tutup satu tab, lalu coba lagi dari halaman.",
  "error.backend.popupLoadFailed": "Pop-up gagal dimuat. Coba masuk lagi dari halaman awal.",
  "error.backend.browserTabNotFound": "Tab browser tidak ditemukan.",
  "error.backend.authActive": "Autentikasi sudah aktif.",
  "error.backend.authWebPageRequired": "Autentikasi aman memerlukan HTTP atau HTTPS.",
  "error.backend.authDigitsRange": "Kode autentikasi harus terdiri dari 4–12 digit.",
  "error.backend.authExpired": "Permintaan autentikasi kedaluwarsa.",
  "error.backend.authDigitsRequired": "Masukkan jumlah digit yang diminta.",
  "error.backend.browserViewProtected": "Tampilan browser dilindungi selama autentikasi.",
  "error.backend.browserPreviewPageChanged": "Halaman browser berubah selama pratinjau. Coba lagi.",
  "error.backend.browserInputProtected": "Input browser dilindungi selama autentikasi.",
  "error.backend.browserClickMoved":
    "Tidak ada yang diklik. Halaman memindahkan target saat penunjuk mendekat sehingga penekanan jatuh pada {element}. Ambil snapshot baru.",
  "error.backend.browserTypingFocusMoved":
    "Halaman memindahkan fokus dari target sebelum pengetikan dimulai. Tidak ada teks yang diketik. Ambil snapshot baru.",
  "error.backend.browserTypingFocusMovedWhileTyping":
    "Halaman memindahkan fokus sebelum seluruh teks selesai diketik. Hanya bagian awal teks yang masuk ke kolom. Ambil snapshot baru dan periksa kolom sebelum mengetik lagi.",
  "error.backend.browserScreenshotViewportCut":
    "Tangkapan layar tidak dapat menampilkan seluruh viewport yang diemulasikan, karena ukuran tampilan browser berubah selama pengambilan. Ambil tangkapan layar lagi.",
  "error.backend.browserTypingSubmitSkipped":
    "Teks sudah ada di kolom, tetapi halaman memindahkan fokus sehingga Enter tidak dikirim. Jangan ketik ulang teks. Ambil snapshot baru.",
  "error.backend.mcpServerHttpCredentials":
    "Server merespons dengan status {status}. Periksa kunci API atau kredensial lain.",
  "error.backend.mcpServerHttpUrl":
    "Server merespons dengan status {status}. Periksa URL. Tautan mungkin salah, kedaluwarsa, atau sudah dihapus.",
  "error.backend.mcpServerTemporaryFailure": "{host} sedang mengalami masalah. Coba lagi dalam beberapa menit.",
  "error.backend.mcpServerBlocksNetwork":
    "{host} memblokir koneksi dari jaringan komputer yang menjalankan OpenBot. Masuk lagi tidak akan membantu. Coba lagi nanti atau gunakan jaringan lain.",
  "error.backend.mcpServerBearerKey":
    "Server ini menggunakan kunci API dan tidak memerlukan proses masuk. Di bagian Header, isi kunci dengan Authorization dan nilai dengan Bearer, satu spasi, lalu kunci API Anda.",
  "error.backend.mcpSignInAppUrl": "Aplikasi masuk memerlukan URL server yang valid.",
  "error.backend.mcpSignInAppClientId": "Masukkan ID klien aplikasi masuk.",
  "error.backend.mcpSignInAppIssuerChanged":
    "Server masuk untuk server MCP ini berubah sehingga OpenBot tidak mengirimkan aplikasi masuk kepadanya. Jika perubahan itu benar, hapus aplikasi masuk dan tambahkan kembali.",
  "error.backend.mcpSignInAppNoServer": "Simpan server MCP ini sebagai server URL sebelum menambahkan aplikasi masuk.",
  "error.backend.mcpSignInAppUnavailable": "Komputer ini tidak dapat menyimpan aplikasi masuk.",
  "error.backend.taskMoveRefused":
    "Hanya pesan yang Anda kirim khusus kepada agen ini yang dapat dijalankan sebagai tugas.",
  "error.backend.taskNotFound": "Tugas ini tidak tersedia.",
  "error.backend.taskClosed": "Tugas ini ditutup. Buka kembali untuk mengirim pesan.",
  "error.backend.taskStillRunning": "Tugas ini masih berjalan. Tunggu hingga berhenti, lalu tutup.",
  "error.backend.threadNotFound": "Utas ini tidak tersedia.",
  "error.backend.threadStillRunning": "Utas ini masih berjalan. Hentikan, lalu coba lagi.",
  "error.backend.threadArchived": "Utas ini diarsipkan. Pulihkan untuk mengirim pesan.",
  "error.backend.threadTitleRequired": "Beri utas judul singkat.",
  "error.backend.threadOpenLimitReached":
    "Agen ini memiliki {count} utas terbuka. Arsipkan satu utas, lalu mulai atau pulihkan utas lain.",
  "error.backend.threadRemoteUnsupported": "Utas hanya tersedia untuk agen di komputer ini.",
  "error.backend.branchSourceBusy": "Hentikan giliran saat ini sebelum membuat cabang obrolan.",
  "error.backend.branchMessageNotFound": "Anda hanya dapat membuat cabang dari jawaban agen yang sudah selesai.",
  "error.backend.branchRemoteUnsupported": "Cabang hanya tersedia untuk agen di komputer ini.",
  "error.backend.feedbackWithdrawRemoteUnsupported": "Untuk menghapus laporan ini, minta agen menghapusnya.",
  "error.backend.threadMoveRefused":
    "Hanya pesan yang Anda kirim khusus kepada agen ini yang dapat dijalankan di utas baru.",
  "error.backend.taskTitleRequired": "Beri tugas judul singkat.",
  "error.backend.taskToolInvalid":
    "Beri tugas judul maksimal 120 karakter dan ringkasan pekerjaan yang harus dilakukan.",
  "error.backend.taskControlInvalid": "Berikan taskId dari tugas yang Anda mulai. Pesan juga memerlukan teks.",
  "error.backend.taskOwnChatOnly":
    "Mulai tugas hanya dari obrolan Anda sendiri. Saluran, percakapan di aplikasi perpesanan, atau tugas lain tidak dapat memulai tugas.",
  "error.backend.taskUnfinishedLimit":
    "Agen ini sudah memiliki {count} tugas yang belum selesai. Mulai tugas lain setelah salah satunya berakhir.",
  "error.backend.taskOpenLimitReached":
    "Agen ini memiliki {count} tugas terbuka. Tutup satu tugas, lalu mulai atau buka tugas lain.",
  "error.backend.taskRemoteUnsupported": "Tugas hanya tersedia untuk agen di komputer ini.",
  "error.backend.taskMessageFailed": "OpenBot gagal mengirim pesan ke tugas. Coba lagi nanti.",
  "error.backend.taskStartFailed": "OpenBot gagal memulai tugas. Kerjakan tugasnya dalam giliran ini.",
  "error.backend.uiBlockActionRunning": "OpenBot masih mengerjakannya. Tunggu hingga selesai.",
  "error.backend.gmailDraftChanged":
    "Draf berubah setelah ditampilkan OpenBot sehingga tidak dikirim. Minta agen menampilkannya kembali.",
  "error.backend.gmailSendFailed": "Gmail tidak mengirim draf: {reason}",
  "error.backend.outlookSendFailed": "Outlook tidak mengirim draf: {reason}",
  "error.backend.memorySourceSignedOut":
    "Belum masuk ke {name} untuk agen ini. Minta pengguna masuk lagi di pengaturan Anda.",
  "error.backend.memorySourceUnavailable":
    "{name} tidak tersedia untuk agen ini. Minta pengguna menghubungkannya kembali di pengaturan Anda.",
  "error.backend.webhookDomainInvalid": "Masukkan nama domain, misalnya hooks.example.com.",
  "error.backend.webhookDomainUnreachable":
    "OpenBot gagal menghubungi https://{domain}. Periksa catatan DNS dan sertifikat TLS, lalu coba lagi.",
  "error.backend.webhookDomainNotForwarded":
    "{domain} tidak meneruskan permintaan webhook secara utuh ke hooks.openbot.run. Periksa proksi, lalu coba lagi.",
  "error.backend.dashboardPageChanged": "Halaman Dasbor berubah. Tinjau dan coba lagi.",
} as const satisfies PartialTranslation<typeof source>;
