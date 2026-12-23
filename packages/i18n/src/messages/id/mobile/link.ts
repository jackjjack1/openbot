import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "OpenBot gagal terhubung. Coba lagi.",
  "mobile.link.invite.signInTitle": "Masuk untuk bergabung ke server ini",
  "mobile.link.invite.signInDescription":
    "Pindai kode QR di OpenBot di komputer Anda. Setelah itu Anda dapat meninjau undangan.",
  "mobile.link.invite.cancel": "Batalkan undangan",
  "mobile.link.pairing.title": "Hubungkan ponsel ini",
  "mobile.link.pairing.alreadySignedIn":
    "Anda sudah masuk. Keluar dari akun di Pengaturan sebelum menghubungkan akun lain.",
  "mobile.link.pairing.description": "Lanjutkan hanya jika Anda meminta tautan Koneksi ponsel ini dari desktop Anda.",
  "mobile.link.pairing.accountService":
    "Tautan ini terhubung ke layanan akun di {origin}, bukan ke layanan akun OpenBot.",
  "mobile.link.pairing.connect": "Hubungkan",
  "mobile.link.plugin.title": "Buka halaman plugin",
  "mobile.link.plugin.description": "Lihat plugin ini di situs web OpenBot.",
  "mobile.link.plugin.openFailed": "Gagal membuka halaman plugin.",
  "mobile.link.plugin.view": "Lihat plugin",
  "mobile.link.email.title": "Buka email ini di komputer",
  "mobile.link.email.description":
    "Halaman Email tersedia di OpenBot di komputer Anda. Anda juga dapat membuka email di browser.",
  "mobile.link.email.browser": "Buka di browser",
  "mobile.link.email.openFailed": "Gagal membuka email di browser.",
  "mobile.link.unavailable.title": "Tautan tidak tersedia",
  "mobile.link.unavailable.description": "Tautan ini tidak valid, tidak lagi tersedia, atau tidak didukung di ponsel.",
  "mobile.link.unavailable.home": "Buka beranda",
  "mobile.link.template.signInTitle": "Masuk untuk menambahkan agen ini",
  "mobile.link.template.signInDescription":
    "Pindai kode QR di OpenBot di komputer Anda. Setelah itu Anda dapat meninjau agen sebelum menambahkannya.",
  "mobile.link.template.loading": "Memuat agen…",
  "mobile.link.template.creator": "Oleh {name}",
  "mobile.link.template.section.instructions": "Instruksi",
  "mobile.link.template.section.skills": "Keahlian",
  "mobile.link.template.section.noSkills": "Tidak ada keahlian.",
  "mobile.link.template.section.routines": "Rutinitas",
  "mobile.link.template.section.noRoutines": "Tidak ada rutinitas.",
  "mobile.link.template.skill.local": "Keahlian lokal (hanya SKILL.md)",
  "mobile.link.template.skill.marketplace": "Keahlian Marketplace, versi {version}",
  "mobile.link.template.server.title": "Tambahkan ke server",
  "mobile.link.template.server.footer": "Hanya server yang Anda miliki atau kelola sebagai admin yang ditampilkan.",
  "mobile.link.template.server.updateRequired": "Perbarui OpenBot di server ini untuk menambahkan agen bersama.",
  "mobile.link.template.server.none": "Anda harus menjadi pemilik atau admin server untuk menambahkan agen bersama.",
  "mobile.link.template.install.action": "Tambah agen",
  "mobile.link.template.install.pending": "Menambahkan…",
  "mobile.link.template.install.failed": "Gagal menambahkan agen.",
  "mobile.link.template.notFound.title": "Agen tidak ditemukan",
  "mobile.link.template.notFound.description":
    "Agen bersama ini tidak ada atau pembuatnya telah membatalkan publikasinya.",
  "mobile.link.template.error.title": "Gagal memuat agen",
  "mobile.link.template.error.loadFailed": "Gagal membaca agen bersama. Coba lagi.",
  "mobile.link.template.error.unsupported":
    "Server ini tidak dapat menambahkan agen bersama. Perbarui OpenBot di komputer yang menjalankan server.",
  "mobile.link.mcpInstall.signInTitle": "Masuk untuk menambahkan server MCP ini",
  "mobile.link.mcpInstall.signInDescription":
    "Pindai kode QR di OpenBot di komputer Anda. Setelah itu, Anda dapat memeriksa server MCP sebelum menambahkannya.",
  "mobile.link.mcpInstall.description": "Tautan eksternal meminta Anda menambahkan server MCP {name} di {url}.",
  "mobile.link.mcpInstall.notSaved":
    "OpenBot baru menyimpan data setelah Anda memeriksa detailnya dan mengetuk Tambah di halaman berikutnya. Lanjutkan hanya jika Anda memercayai tautan ini.",
  "mobile.link.mcpInstall.server.title": "Tambahkan ke server",
  "mobile.link.mcpInstall.server.footer": "Hanya server tempat Anda dapat mengelola server MCP yang ditampilkan.",
  "mobile.link.mcpInstall.server.none":
    "Anda tidak dapat menambahkan server MCP ke server Anda. Minta akses kepada pemilik atau admin, atau perbarui OpenBot di server.",
  "mobile.link.mcpInstall.refused.title": "Tidak dapat menambahkan server MCP ini",
  "mobile.link.mcpInstall.refused.config": "Tautan ini rusak atau formatnya tidak dapat dibaca oleh OpenBot.",
  "mobile.link.mcpInstall.refused.name": "Tautan ini tidak berisi nama server yang valid.",
  "mobile.link.mcpInstall.refused.stdio":
    "Tautan ini meminta Anda menjalankan perintah. Tautan hanya dapat menambahkan server MCP jarak jauh (HTTP). Untuk menggunakan perintah, tambahkan server secara manual di pengaturan server.",
  "mobile.link.mcpInstall.refused.transport":
    "Tautan ini menggunakan SSE. Tautan hanya dapat menambahkan server MCP yang menggunakan Streamable HTTP.",
  "mobile.link.mcpInstall.refused.credentials":
    "Tautan ini berisi header atau nilai variabel lingkungan, misalnya kunci. OpenBot tidak menerima data tersebut dari tautan. Tambahkan server secara manual.",
  "mobile.link.mcpInstall.refused.url": "Tautan ini tidak berisi alamat server http atau https yang valid.",
} as const satisfies PartialTranslation<typeof source>;
