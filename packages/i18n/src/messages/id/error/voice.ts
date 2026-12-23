import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/voice";

export const messages = {
  "error.voice.downloadFailed": "Gagal mengunduh model suara. Coba lagi.",
  "error.voice.downloadUnreachable":
    "Gagal terhubung ke huggingface.co untuk mengunduh model suara. Periksa koneksi internet dan pengaturan proksi, lalu coba lagi.",
  "error.voice.downloadDiskSpace":
    "Ruang disk yang tersedia tidak cukup untuk model suara. Kosongkan sebagian ruang, lalu coba lagi.",
  "error.voice.downloadDamaged": "Unduhan model suara rusak. Coba lagi.",
  "error.voice.downloadUnavailable": "huggingface.co belum dapat mengirim model suara. Coba lagi nanti.",
  "error.voice.downloadStopped": "Unduhan model suara dihentikan.",
  "error.voice.removeBusy": "Tunggu hingga transkripsi suara selesai, lalu hapus model.",
  "error.voice.removeFailed": "Gagal menghapus model suara. Coba lagi.",
  "error.voice.runtimeUnavailable": "Transkripsi suara lokal tidak tersedia di platform ini.",
  "error.voice.modelUnavailable": "Model suara tidak tersedia.",
  "error.voice.transcriptionTimedOut": "Waktu transkripsi suara habis.",
  "error.voice.prepareRequired":
    "Transkripsi suara lokal tidak tersedia. Jalankan `bun run voice:prepare` dan mulai ulang OpenBot.",
  "error.voice.runtimeLoadFailed":
    "Transkripsi suara lokal gagal dimulai. Perbarui OpenBot atau pilih model dikte cloud atau server suara di Pengaturan → Suara.",
  "error.voice.transcriptionFailed": "OpenBot tidak dapat mentranskripsikan rekaman ini.",
  "error.voice.notUnderstood":
    "OpenBot gagal memahami rekaman ini. Ucapkan lagi atau periksa bahasa dan model pengenalan ucapan di Pengaturan → Suara.",
  "error.voice.videoModelMissing": "Belum ada model pengenalan ucapan untuk rekaman di Pengaturan → Suara.",
  "error.voice.videoModelMissingServer":
    "Belum ada model pengenalan ucapan di server ini. Pemilik atau admin dapat menyiapkan model di bagian Pengenalan ucapan dalam pengaturan server.",
  "error.voice.cloud.keyRequired": "Tambahkan kunci API {provider} Anda di Pengaturan → Suara.",
  "error.voice.cloud.keyRejected": "{provider} tidak menerima kunci API. Periksa kunci di Pengaturan → Suara.",
  "error.voice.cloud.quotaExceeded": "Kuota {provider} Anda sudah habis.",
  "error.voice.cloud.rateLimited": "{provider} sedang sibuk. Coba lagi sebentar lagi.",
  "error.voice.cloud.termsRequired": "Setujui ketentuan ElevenLabs di akun ElevenLabs Anda, lalu coba lagi.",
  "error.voice.cloud.streamEnded": "Aliran dikte berakhir. Rekam lagi.",
  "error.voice.cloud.tooLong": "Rekaman terlalu panjang.",
  "error.voice.cloud.keySaveFailed": "Gagal menyimpan kunci API {provider}.",
  "error.voice.speech.runtimeUnavailable": "Ucapan lokal tidak tersedia di platform ini.",
  "error.voice.speech.modelRequired": "Unduh model ucapan di Pengaturan → Suara.",
  "error.voice.speech.timedOut": "Waktu pembacaan balasan habis.",
  "error.voice.speech.failed": "OpenBot gagal membacakan balasan.",
  "error.voice.speech.providerFailed": "{provider} tidak mengirim audio. Coba lagi.",
  "error.voice.speech.providerRefused": "{provider} menolak membuat audio: {reason}",
  "error.voice.speech.providerUnreachable": "Gagal terhubung ke {provider}. Periksa koneksi.",
  "error.voice.recordingNotKept": "OpenBot gagal menyimpan rekaman suara.",
  "error.voice.live.timedOut": "Suara langsung Codex tidak dimulai tepat waktu. Coba lagi.",
  "error.voice.live.failed": "Suara langsung berhenti: {reason}",
  "error.voice.live.disconnected": "Koneksi suara langsung terputus.",
  "error.voice.live.connectionLost": "Koneksi suara langsung terputus. Aktifkan mikrofon untuk memulainya kembali.",
  "error.voice.live.startFailed":
    "Suara langsung gagal dimulai. Coba lagi nanti atau nonaktifkan suara langsung di Pengaturan untuk mengobrol dengan suara. Alasan: {reason}",
  "error.voice.live.hostFailed":
    "Server gagal memulai suara langsung. Jika server menjalankan OpenBot versi lama, minta pemiliknya memperbarui OpenBot di komputer itu, lalu coba lagi. Anda juga dapat menonaktifkan suara langsung di Pengaturan untuk mengobrol dengan suara.",
  "error.voice.live.signIn": "Masuk ke Codex dengan akun ChatGPT Anda untuk menggunakan suara langsung.",
  "error.voice.live.chooseAccount":
    "Akun ChatGPT ini tidak dapat menggunakan suara langsung. Di Pengaturan → Suara, pilih akun dengan paket yang mencakup suara.",
  "error.voice.live.unavailable": "OpenAI gagal memulai suara langsung. Masalah ada di pihak OpenAI. Coba lagi nanti.",
  "error.voice.live.refused":
    "OpenAI menolak memulai suara langsung. Coba lagi nanti atau nonaktifkan suara langsung di Pengaturan untuk mengobrol dengan suara.",
  "error.voice.live.off": "Suara langsung Codex nonaktif. Aktifkan di Pengaturan → Suara.",
  "error.voice.geminiLive.off": "Suara langsung Gemini nonaktif. Aktifkan di Pengaturan → Suara.",
  "error.voice.geminiLive.serverKeyRequired":
    "Server ini tidak memiliki kunci API Gemini. Pemilik atau admin dapat menambahkannya di Pengaturan server → Pengaturan bawaan agen.",
  "error.voice.geminiLive.serverKeyRejected":
    "Google tidak menerima kunci API Gemini server ini. Pemilik atau admin dapat mengubahnya di Pengaturan server → Pengaturan bawaan agen.",
  "error.voice.geminiLive.unavailable": "Kunci API Gemini ini tidak dapat menggunakan Gemini 4 Live.",
  "error.voice.geminiLive.failed": "Suara langsung Gemini gagal dimulai: {reason}",
  "error.voice.geminiLive.badAnswer": "Google mengirim respons yang tidak dapat dibaca OpenBot. Coba lagi.",
  "error.voice.geminiLive.connectionLost":
    "Koneksi suara langsung Gemini terputus. Aktifkan mikrofon untuk memulainya kembali.",
  "error.voice.server.routeOff": "Server suara belum disiapkan untuk ini. Periksa Pengaturan → Suara.",
  "error.voice.server.keyRefused": "{host} menolak kunci API.",
  "error.voice.server.invalidAnswer": "{host} tidak mengirim jawaban yang kompatibel dengan OpenAI.",
  "error.voice.server.invalidAudio":
    "{host} mengirim audio yang tidak dapat diputar OpenBot. Gunakan server yang mengirim WAV.",
  "error.voice.server.tooLarge": "Jawaban dari {host} terlalu besar.",
  "error.voice.server.modelUnsupported":
    "{host} tidak dapat mentranskripsikan audio dengan {model}. Di Pengaturan → Suara, pilih model dikte lain untuk server suara.",
  "error.voice.server.speechModelUnsupported":
    "{host} tidak dapat membacakan balasan dengan {model}. Di Pengaturan → Suara, pilih model balasan lisan lain untuk server suara.",
  "error.voice.server.noModels": "{host} tidak memiliki model untuk dikte atau balasan lisan. Periksa alamatnya.",
  "error.voice.host.preparing": "Server sedang mengunduh model pengenalan ucapannya. Coba lagi dalam beberapa menit.",
  "error.voice.host.notSetUp":
    "Pengenalan ucapan belum disiapkan di server ini. Minta pemiliknya menyiapkannya di Pengaturan → Suara.",
  "error.voice.host.invalidRecording": "Rekaman tidak valid. Rekam lagi.",
  "error.voice.host.tooLong": "Rekaman terlalu panjang. Bicaralah maksimal 2 menit.",
} as const satisfies PartialTranslation<typeof source>;
