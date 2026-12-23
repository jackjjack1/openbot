import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/provider";

export const messages = {
  "status.provider.downloadStopped": "Unduhan terhenti. Coba lagi.",
  "status.provider.downloadFailed": "Unduhan gagal. Coba lagi.",
  "status.provider.updateWaiting": "Pembaruan dimulai saat giliran saat ini berakhir.",
  "status.provider.confirmContinue": "Lanjutkan",
  "status.provider.confirmCancel": "Batal",
  "status.provider.retryUnreachable":
    "{provider} tidak dapat terhubung ke servernya. Percobaan ulang {attempt} dari {maxAttempts}.",
  "status.provider.retryServerError":
    "Server {provider} sedang sibuk atau mengalami kesalahan. Percobaan ulang {attempt} dari {maxAttempts}.",
  "status.provider.retryUnreachableAgain": "{provider} tidak dapat terhubung ke servernya dan sedang mencoba lagi.",
  "status.provider.retryServerErrorAgain":
    "Server {provider} sedang sibuk atau mengalami kesalahan. {provider} mencoba lagi.",
  "status.provider.retryEmptyAnswer":
    "Model mengirim balasan kosong ke {provider}. Percobaan ulang {attempt} dari {maxAttempts}.",
  "status.provider.retryEmptyAnswerAgain": "Model mengirim balasan kosong ke {provider}. {provider} mencoba lagi.",
  "status.provider.modelRetryUnreachable":
    "{provider} tidak dapat terhubung ke penyedia model. Mencoba lagi untuk ke-{attempt} kalinya.",
  "status.provider.modelRetryServerError":
    "Penyedia model sedang sibuk atau mengalami kesalahan. {provider} mencoba lagi untuk ke-{attempt} kalinya.",
  "status.provider.modelRetryOutOfMemory":
    "Server model kehabisan memori untuk obrolan ini. {provider} mencoba lagi untuk ke-{attempt} kalinya. Obrolan baru memerlukan lebih sedikit memori.",
  "status.provider.modelRetryRateLimited":
    "Penyedia model membatasi jumlah permintaan. {provider} mencoba lagi untuk ke-{attempt} kalinya.",
  "status.provider.endpointRetryNotFound":
    "OpenBot tidak dapat menemukan {host}, alamat “{provider}”. Mencoba lagi untuk ke-{attempt} kalinya.",
  "status.provider.endpointRetryRefused":
    "“{provider}” di {host} tidak menerima koneksi. OpenBot mencoba lagi untuk ke-{attempt} kalinya.",
  "status.provider.endpointRetryCertificate":
    "Sertifikat keamanan “{provider}” di {host} tidak tepercaya. OpenBot mencoba lagi untuk ke-{attempt} kalinya.",
  "status.provider.endpointRetryUnreachable":
    "OpenBot tidak dapat terhubung ke “{provider}” di {host}. Mencoba lagi untuk ke-{attempt} kalinya.",
  "status.provider.modelRetryRecovered": "Penyedia model kembali merespons.",
  "status.provider.modelAttemptRetried": "Model berhenti sebelum selesai. {provider} mencoba lagi.",
  "status.provider.retryRecovered": "{provider} kembali menerima jawaban dari servernya.",
  "status.provider.claudeFastModeNeedsUsageCredits":
    "Claude menjawab dengan kecepatan standar. Mode cepat pada langganan Claude menggunakan kredit pemakaian. Aktifkan kredit tersebut di akun Claude Anda.",
  "status.provider.claudeFastModeNotOnPlan":
    "Claude menjawab dengan kecepatan standar. Paket Claude Anda tidak mencakup mode cepat.",
  "status.provider.claudeFastModeNotFirstParty":
    "Claude menjawab dengan kecepatan standar. Mode cepat hanya berfungsi dengan kunci API Anthropic atau langganan Claude, bukan dengan Bedrock, Vertex, Foundry, atau gateway.",
  "status.provider.claudeFastModeModelNotAllowed":
    "Claude menjawab dengan kecepatan standar. Model ini tidak dapat menggunakan mode cepat di akun Anda.",
  "status.provider.claudeFastModeTurnedOff":
    "Claude menjawab dengan kecepatan standar. Mode cepat dinonaktifkan di pengaturan Claude Code atau oleh organisasi Anda.",
  "status.provider.claudeFastModeUnavailable":
    "Claude menjawab dengan kecepatan standar. Claude Code gagal menggunakan mode cepat untuk giliran ini.",
  "status.provider.claudeOwnApiKey":
    "Claude Code diatur untuk menggunakan kunci API Anthropic. Anthropic membebankan biaya setiap permintaan ke kredit API kunci itu, bukan ke paket Claude Anda. Untuk menggunakan paket Anda, hapus kunci dari pengaturan Claude Code atau variabel lingkungan, lalu mulai ulang OpenBot.",
  "status.provider.accountRemovesAfterTurn":
    "OpenBot akan menghapus akun ini saat giliran yang sedang berjalan berakhir. Agennya kemudian menggunakan akun lain.",
} as const satisfies PartialTranslation<typeof source>;
