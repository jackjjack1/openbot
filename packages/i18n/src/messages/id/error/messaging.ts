import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/messaging";

export const messages = {
  "error.messaging.notConnected": "Ruang kerja Slack ini belum terhubung.",
  "error.messaging.unsupported": "Komputer ini tidak dapat terhubung ke Slack.",
  "error.messaging.relayUnavailable":
    "OpenBot tidak dapat menerima peristiwa Slack di komputer ini. Masuk, beri nama komputer ini, lalu coba lagi.",
  "error.messaging.discordNotConnected": "Server Discord ini belum terhubung.",
  "error.messaging.discordUnsupported": "Komputer ini tidak dapat terhubung ke Discord.",
  "error.messaging.discordRelayUnavailable":
    "OpenBot tidak dapat menerima peristiwa Discord di komputer ini. Masuk, beri nama komputer ini, lalu coba lagi.",
  "error.messaging.discordRolesUnsupported": "OpenBot belum dapat menampilkan daftar peran Discord. Coba lagi nanti.",
  "error.messaging.telegramNotConnected": "Obrolan Telegram ini belum terhubung.",
  "error.messaging.telegramUnsupported": "Komputer ini tidak dapat terhubung ke Telegram.",
  "error.messaging.telegramRelayUnavailable":
    "OpenBot tidak dapat menghubungi Telegram di komputer ini. Masuk, beri nama komputer ini, lalu coba lagi.",
  "error.messaging.telegramRelayUnreachable":
    "OpenBot tidak dapat terhubung ke layanannya dari komputer ini. Periksa koneksi internet, VPN, proksi, atau firewall, lalu coba lagi.",
  "error.messaging.telegramRelayCertificate":
    "OpenBot tidak dapat membuat koneksi aman ke layanannya dari komputer ini. Penyebabnya mungkin perangkat lunak keamanan yang memindai lalu lintas HTTPS atau tanggal dan waktu yang salah di komputer ini. Periksa keduanya, lalu coba lagi.",
  "error.messaging.telegramServiceUnavailable": "OpenBot belum dapat menghubungkan Telegram. Coba lagi nanti.",
  "error.messaging.whatsappNotConnected": "Nomor WhatsApp ini belum terhubung.",
  "error.messaging.whatsappUnsupported": "Komputer ini tidak dapat terhubung ke WhatsApp.",
  "error.messaging.whatsappTooManySenders": "Satu nomor WhatsApp dapat mengizinkan hingga 200 kontak dan grup.",
  "error.messaging.whatsappNumberNotFound":
    "Nomor ini tidak memiliki akun WhatsApp. Ketik nomor beserta kode negara, misalnya +44 7700 900123.",
  "error.messaging.whatsappSenderNotFound": "Kontak atau grup ini sudah tidak ada dalam daftar.",
  "error.messaging.whatsappRequestEnded":
    "Permintaan ini telah berakhir. Minta orang tersebut mengirim pesan lagi untuk mendapatkan kode baru.",
  "error.messaging.whatsappAgentUnsupported": "Komputer ini tidak dapat menghubungkan agen WhatsApp.",
  "error.messaging.whatsappAgentAgentMissing": "Agen ini sudah tidak ada. Pilih agen lain.",
  "error.messaging.whatsappAgentTokenRefused":
    "WhatsApp tidak menerima kunci API ini. Salin ulang kunci dari WhatsApp → Pengaturan → Agen atau buat kunci baru.",
  "error.messaging.whatsappAgentUnreachable":
    "OpenBot belum dapat menghubungi WhatsApp. Periksa koneksi internet dan coba lagi.",
  "error.messaging.whatsappAgentLimit":
    "WhatsApp mengizinkan hingga 5 agen. Putuskan koneksi salah satu agen di sini, lalu hubungkan kunci baru.",
  "error.messaging.memoryLimit":
    "Ruang kerja yang terhubung dapat memiliki hingga {limit} memori. Hapus satu terlebih dahulu.",
} as const satisfies PartialTranslation<typeof source>;
