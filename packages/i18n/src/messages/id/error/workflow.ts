import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/workflow";

export const messages = {
  "error.workflow.missing": "Alur kerja ini sudah tidak ada.",
  "error.workflow.versionMissing": "Versi alur kerja ini sudah tidak ada.",
  "error.workflow.annotation": "Teks, catatan, dan bentuk tidak dapat memiliki koneksi.",
  "error.workflow.port": "Salah satu langkah tidak dapat menerima jenis masukan ini.",
  "error.workflow.unknownValue":
    "OpenBot ini tidak mengenali salah satu pengaturan langkah. Perbarui OpenBot, lalu coba lagi.",
  "error.workflow.branch": "Hanya kondisi yang dapat memiliki koneksi ya dan tidak.",
  "error.workflow.conditionBranch": "Setiap koneksi dari kondisi harus berupa ya atau tidak.",
  "error.workflow.duplicateEdge": "Kedua langkah ini sudah memiliki koneksi ini.",
  "error.workflow.serverTooOld":
    "Server ini tidak mendukung alur kerja. Perbarui OpenBot di komputer yang menjalankannya.",
  "error.workflow.newerSteps":
    "Alur kerja ini berisi langkah dari versi OpenBot yang lebih baru. Perbarui OpenBot untuk mengubahnya.",
  "error.workflow.nodeUnsupported": "Versi OpenBot ini belum dapat menjalankan langkah gambar, file, dan pesan.",
  "error.workflow.approvalAlone":
    "Langkah persetujuan tidak dapat dijalankan sendiri. Jalankan seluruh alur kerja atau jalankan mulai dari langkah ini.",
  "error.workflow.interrupted": "OpenBot berhenti saat langkah ini berjalan. Jalankan lagi.",
  "error.workflow.agentMissing": "Pilih agen untuk langkah ini.",
  "error.workflow.handoffFailed": "OpenBot gagal mengirim langkah ini ke agennya.",
  "error.workflow.agentStepEnded": "Pesan agen untuk langkah ini dihapus sebelum agen menjawab.",
  "error.workflow.agentStepStopped": "Agen berhenti sebelum menjawab langkah ini. Jalankan langkah ini lagi.",
  "error.workflow.conditionUnclear": "Model tidak menjawab ya atau tidak.",
  "error.workflow.answerInvalid":
    "Jawaban tidak memuat kolom yang diminta langkah ini: {fields}. Jalankan langkah ini lagi.",
  "error.workflow.answerSetup":
    "Ada masalah pada kolom jawaban alur kerja ini: {fields}. Perbaiki alur kerja, lalu jalankan langkah ini lagi.",
  "error.workflow.answerSourceEnded":
    "Kolom berikut tidak memiliki nilai karena langkah yang menghasilkannya belum selesai: {fields}. Jalankan ulang langkah itu terlebih dahulu.",
  "error.workflow.runInputInvalid":
    "Masukan pelaksanaan tidak sesuai dengan kolom jawaban pemicu: {fields}. Kirim satu objek JSON yang memuat kolom tersebut.",
  "error.workflow.sourceNotDone":
    "Salah satu langkah sebelumnya gagal atau berhenti saat terakhir dijalankan. Jalankan ulang langkah itu terlebih dahulu.",
  "error.workflow.checkInvalid": "Pemeriksaan langkah ini tidak valid. Perbaiki, lalu jalankan langkah ini lagi.",
  "error.workflow.modelFailed": "Model gagal menjawab. Jalankan langkah ini lagi.",
  "error.workflow.modelTimedOut":
    "Model tidak menjawab tepat waktu. Pilih tingkat upaya lebih rendah atau model yang lebih cepat untuk langkah ini, lalu jalankan lagi.",
  "error.workflow.modelToolUse":
    "Model mencoba menggunakan alat, tetapi langkah ini hanya dapat menjawab dengan teks. Jalankan langkah ini lagi atau pilih model lain untuk langkah ini.",
  "error.workflow.modelImageUnsupported":
    "Model pada langkah ini tidak dapat membaca gambar. Pilih model yang dapat membaca gambar atau hapus koneksi gambar.",
  "error.workflow.modelImageType":
    "Langkah model hanya dapat membaca gambar PNG, JPEG, GIF, dan WebP. Hubungkan gambar dengan salah satu format tersebut.",
  "error.workflow.modelUnavailable": "Model pada langkah ini tidak tersedia. Pilih model lain untuk langkah ini.",
  "error.workflow.providerBusy": "Penyedia sedang sibuk. Tunggu beberapa menit, lalu jalankan langkah ini lagi.",
  "error.workflow.providerOffline":
    "OpenBot gagal menghubungi penyedia. Periksa koneksi internet, lalu jalankan langkah ini lagi.",
  "error.workflow.providerBilling":
    "Akun tidak memiliki kredit atau paketnya tidak mencakup model ini. Periksa paket atau pilih model lain.",
  "error.workflow.modelRefused": "Penyedia tidak mengizinkan akun ini menggunakan model tersebut. Pilih model lain.",
  "error.workflow.modelRefusedReason":
    "Pilih model lain. Penyedia tidak mengizinkan akun ini menggunakan model tersebut: “{reason}”",
  "error.workflow.contentBlocked":
    "Penyedia memblokir masukan. Ubah masukan atau prompt, lalu jalankan langkah ini lagi.",
  "error.workflow.inputTooLong": "Masukan terlalu panjang untuk model ini. Persingkat atau pilih model lain.",
  "error.workflow.requestRefused": "Penyedia tidak menerima langkah ini. Pilih model lain.",
  "error.workflow.requestRefusedReason": "Pilih model lain. Penyedia tidak menerima langkah ini: “{reason}”",
  "error.workflow.providerRefused": "Pilih model lain atau jalankan langkah ini lagi. Pesan penyedia: “{reason}”",
  "error.workflow.modelBusy": "Permintaan model lain sedang diproses. Jalankan langkah ini lagi sebentar lagi.",
  "error.workflow.mediaFailed": "Model gagal membuat gambar atau video. Jalankan langkah ini lagi.",
  "error.workflow.mediaNotMade": "Model tidak membuat gambar atau video. Jawabannya: {answer}",
  "error.workflow.pictureMissing": "Gambar sudah tidak ada di server. Kirim ulang.",
  "error.workflow.pictureType": "Gunakan gambar PNG, JPEG, atau WebP.",
  "error.workflow.assetType":
    "Gunakan gambar PNG, JPEG, atau WebP, video MP4 atau MOV, atau file audio MP3, M4A, WAV, AAC, OGG, atau FLAC.",
  "error.workflow.mediaInputMissing":
    "Gambar dari salah satu langkah sebelumnya tidak tersedia. Jalankan ulang langkah itu.",
  "error.workflow.mediaEmptyRequest":
    "Tulis deskripsi atau jalankan langkah sebelumnya agar ada masukan teks atau gambar.",
  "error.workflow.mediaInputNotImage": "Langkah ini hanya menerima gambar, bukan video. Hapus koneksi dari video.",
  "error.workflow.mediaInputTooLarge":
    "Gambar untuk langkah ini terlalu besar. Gunakan gambar berukuran maksimal 7 MB per gambar dan total maksimal 14 MB.",
  "error.workflow.mediaInputType":
    "Model ini hanya menerima gambar PNG, JPEG, dan WebP. Hubungkan gambar dengan salah satu format tersebut.",
  "error.workflow.creditMediaPictureRequired":
    "Model ini memerlukan gambar. Hubungkan langkah gambar ke langkah ini, lalu jalankan lagi.",
  "error.workflow.creditMediaPromptRequired":
    "Model ini memerlukan deskripsi. Tulis deskripsi di langkah ini atau hubungkan langkah teks ke langkah ini.",
  "error.workflow.mediaInputNotClip": "Masukan ini hanya menerima video dan file audio. Hapus koneksi dari file.",
  "error.workflow.stepMissing": "Langkah ini sudah tidak ada.",
  "error.workflow.nodeMissing": "Langkah ini tidak ada dalam alur kerja.",
  "error.workflow.runMissing": "Pelaksanaan ini sudah tidak ada.",
  "error.workflow.queuedMissing": "Peristiwa dalam antrean ini sudah tidak ada.",
  "error.workflow.githubItemBusy":
    "Pelaksanaan untuk isu atau pull request ini masih terbuka. Peristiwa ini dimulai setelah pelaksanaan itu berakhir.",
  "error.workflow.notRetryable": "Hanya langkah yang gagal atau berhenti yang dapat dijalankan ulang.",
  "error.workflow.noDecision": "Langkah ini tidak menunggu keputusan.",
  "error.workflow.outputPlaceMissing": "Pilih tujuan pesan untuk keluaran ini.",
  "error.workflow.outputChannelMissing": "Pilih saluran untuk keluaran ini.",
  "error.workflow.outputChannelFailed": "OpenBot gagal mengirim hasil ke saluran. Jalankan langkah ini lagi.",
  "error.workflow.discordNoMessage":
    "Keluaran ini menindaklanjuti pesan Discord yang memulai pelaksanaan. Mulai pelaksanaan dari sebutan di Discord atau pilih Kirim ke saluran.",
  "error.workflow.slackNoMessage":
    "Keluaran ini menindaklanjuti pesan Slack yang memulai pelaksanaan. Mulai pelaksanaan dari sebutan di Slack atau pilih Kirim ke saluran.",
  "error.workflow.telegramNoMessage":
    "Keluaran ini menindaklanjuti pesan Telegram yang memulai pelaksanaan. Mulai pelaksanaan dari sebutan di Telegram atau pilih Kirim di obrolan.",
  "error.workflow.emailNoMessage":
    "Keluaran ini membalas email yang memulai pelaksanaan. Mulai pelaksanaan dari email baru di kotak surat ini atau pilih Email baru.",
  "error.workflow.emailNoRecipient": "Tambahkan alamat di kolom Kepada.",
  "error.workflow.emailNoSubject": "Tambahkan subjek email.",
  "error.workflow.emailMailboxGone": "Kotak surat untuk keluaran ini telah dihapus. Pilih kotak surat lagi.",
  "error.workflow.emailOff":
    "OpenBot belum dapat terhubung ke kotak surat. Periksa kotak surat di Email, lalu coba lagi.",
  "error.workflow.emailRefused": "Server email menolak email ini. Periksa alamat dan ukuran email.",
  "error.workflow.emailUncertain":
    "Pengiriman email terhenti. Email mungkin sudah terkirim. Periksa folder Terkirim sebelum mencoba lagi.",
  "error.workflow.emailDisabled":
    "Email nonaktif di server ini. Pemilik atau admin dapat mengaktifkannya di pengaturan server.",
  "error.workflow.outputConnectionOff":
    "Koneksi perpesanan untuk keluaran ini nonaktif atau sudah dihapus. Pilih tujuan lagi.",
  "error.workflow.outputNotRunning": "Koneksi perpesanan sedang tidak berjalan. Coba lagi saat koneksi berjalan.",
  "error.workflow.outputRefused": "Tujuan menolak pesan. Pastikan OpenBot dapat mengirim pesan ke sana.",
  "error.workflow.outputUncertain":
    "Pengiriman pesan terhenti. Sebagian pesan mungkin sudah sampai di tujuan. Periksa di sana sebelum mencoba lagi.",
  "error.workflow.tooLarge":
    "Alur kerja ini terlalu besar untuk disimpan. Hapus beberapa gambar atau teks panjang, lalu coba lagi.",
  "error.workflow.tooLargeToSend":
    "Alur kerja ini terlalu besar untuk dikirim ke komputer lain. Buka di komputer yang menjalankan server.",
  "error.workflow.webhookMissing": "Langkah ini bukan pemicu webhook. Simpan alur kerja, lalu coba lagi.",
  "error.workflow.githubActionMissing": "Pilih tindakan keluaran ini di GitHub.",
  "error.workflow.githubRepositoryMissing": "Pilih repositori untuk keluaran ini.",
  "error.workflow.githubItemMissing":
    "Keluaran ini tidak memiliki isu atau pull request. Mulai pelaksanaan dari peristiwa GitHub atau masukkan nomornya di bagian masukan.",
  "error.workflow.githubPullRequestOnly": "Tindakan ini hanya berlaku untuk pull request.",
  "error.workflow.githubTextMissing":
    "Keluaran ini tidak memiliki teks untuk dikirim. Hubungkan langkah yang menulis teks.",
  "error.workflow.githubEventText":
    "Keluaran ini tidak dapat mengirim peristiwa mentah dari pemicu. Tempatkan agen di antara pemicu dan keluaran ini.",
  "error.workflow.githubChoiceMissing": "Pilih label atau orang untuk keluaran ini.",
  "error.workflow.githubChoseNothing": "Model tidak memilih label atau orang dari repositori ini.",
  "error.workflow.githubNotConnected": "Hubungkan GitHub di komputer yang menjalankan alur kerja ini.",
  "error.workflow.githubNoAccess":
    "GitHub App OpenBot tidak dapat melihat repositori atau item ini. Buka GitHub dan berikan akses.",
  "error.workflow.githubNoWrite":
    "GitHub App OpenBot tidak dapat mengubah repositori ini. Buka GitHub dan berikan akses.",
  "error.workflow.githubLocked": "Percakapan ini terkunci di GitHub.",
  "error.workflow.githubRefused": "GitHub menolak perubahan: {detail}",
  "error.workflow.githubUnreachable": "OpenBot gagal menghubungi GitHub. Jalankan langkah ini lagi.",
  "error.workflow.githubUncertain":
    "Pengiriman perubahan terhenti. Perubahan mungkin sudah ada di GitHub. Periksa di sana sebelum menjalankan langkah ini lagi.",
  "error.workflow.githubNoEvent": "Tidak ada isu atau pull request di GitHub yang dapat mengaktifkan pemicu ini.",
  "error.workflow.sunraSignIn": "Masuk ke Sunra di Aplikasi untuk menggunakan model Sunra.",
  "error.workflow.sunraNoCredits":
    "Kredit akun Sunra Anda tidak cukup. Tambahkan kredit di sunra.ai/pricing, lalu jalankan langkah ini lagi.",
  "error.workflow.sunraNeedsPlan":
    "Model Sunra ini memerlukan paket Sunra. Dapatkan paket di sunra.ai/pricing atau pilih model lain.",
  "error.workflow.sunraTeamInputs":
    "Sunra hanya dapat menggunakan gambar masukan dengan akun Personal. Pilih akun Personal di Sunra atau hapus koneksi gambar.",
  "error.workflow.sunraFailed": "Sunra gagal membuat file: {reason}",
  "error.workflow.sunraTimeout":
    "Sunra tidak menyelesaikan file tepat waktu. Periksa proyek OpenBot di sunra.ai sebelum menjalankan langkah ini lagi.",
  "error.workflow.higgsfieldSignIn": "Masuk ke Higgsfield di Aplikasi untuk menggunakan model Higgsfield.",
  "error.workflow.higgsfieldNoCredits":
    "Kredit akun Higgsfield Anda tidak cukup. Tambahkan kredit di higgsfield.ai/pricing, lalu jalankan langkah ini lagi.",
  "error.workflow.higgsfieldNeedsPlan":
    "Model Higgsfield ini memerlukan paket Higgsfield. Dapatkan paket di higgsfield.ai/pricing atau pilih model lain.",
  "error.workflow.higgsfieldBlocked":
    "Higgsfield tidak membuat file karena pemeriksaan kontennya menghentikan proses. Ubah prompt atau gambar masukan, lalu jalankan langkah ini lagi.",
  "error.workflow.higgsfieldFailed": "Higgsfield gagal membuat file: {reason}",
  "error.workflow.higgsfieldTimeout":
    "Higgsfield tidak menyelesaikan file tepat waktu. Periksa riwayat Anda di higgsfield.ai sebelum menjalankan langkah ini lagi.",
} as const satisfies PartialTranslation<typeof source>;
