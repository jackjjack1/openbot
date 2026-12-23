import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/mcp";

export const messages = {
  "mcp.connect.unreachable": "Server tersebut tidak dapat dijangkau.",
  "mcp.connect.title": "Hubungkan {name}",
  "mcp.connect.notConnected": "Tidak terhubung",
  "mcp.connect.close": "Tutup dialog koneksi {name}",
  "mcp.connect.getKey": "Dapatkan kunci",
  "mcp.connect.useKey": "Gunakan kunci API sebagai gantinya",
  "mcp.connect.useSignIn": "Masuk sebagai gantinya",
  "mcp.connect.keyDescription":
    "Tempel kredensial dari akun {name} Anda. OpenBot menggunakannya untuk terhubung dan menyimpannya di {host}.",
  "mcp.connect.thisComputer": "komputer ini",
  "mcp.connect.noCredentialDescription":
    "{name} tidak meminta kredensial. OpenBot akan terhubung satu kali untuk melihat alat yang tersedia.",
  "mcp.connect.connect": "Hubungkan",
  "mcp.connect.required": "Wajib diisi.",
  "mcp.connect.keptOn": "Disimpan di {host}.",
  "mcp.connect.httpsLinkRequired": "Masukkan tautan https dari {hostname}.",
  "mcp.local.description":
    "{name} menjalankan server ini di aplikasi desktopnya di komputer ini. Aktifkan di sana, lalu hubungkan.",
  "mcp.local.stepsTitle": "Aktifkan server di {name}",
  "mcp.local.address": "Alamat",
  "mcp.local.docs": "Panduan penyiapan",
  "mcp.signIn.description":
    "Masuk ke akun {name} Anda. OpenBot mendapatkan akses ke alat yang tersedia untuk akun tersebut tanpa menerima kata sandi Anda.",
  "mcp.signIn.waiting": "Menunggu browser…",
  "mcp.signIn.continue": "Lanjutkan ke {name}",
  "mcp.signIn.pageDescription": "Halaman ini terbuka di browser di {host}. Masuk di sini.",
  "mcp.signIn.copyHint": "Jika halaman tidak dimuat, salin tautan dan buka di browser lain.",
  "mcp.signIn.copyLink": "Salin tautan",
  "mcp.signIn.pasteHint":
    "Jika Anda masuk di perangkat lain, salin alamat yang ditampilkan browser setelah selesai, lalu tempel di sini.",
  "mcp.test.connected": { other: "Terhubung · {count} alat" },
  "mcp.test.noTools":
    "Terhubung, tetapi server tidak mencantumkan alat apa pun. Periksa alat yang aktif di pengaturan layanan tersebut, lalu uji lagi.",
  "mcp.status.testing": "Menguji…",
  "mcp.status.failed": "Gagal",
  "mcp.status.enabled": "Aktif",
  "mcp.status.disabled": "Nonaktif",
  "mcp.status.signedIn": "Sudah masuk",
  "mcp.status.signingIn": "Sedang masuk…",
  "mcp.status.signInNeeded": "Perlu masuk",
  "mcp.status.signInAppNeeded": "Perlu aplikasi untuk masuk",
  "mcp.status.refused": "Ditolak",
  "mcp.status.checkUrl": "Periksa URL",
  "mcp.status.noAnswer": "Tidak ada respons",
  "mcp.status.didNotStart": "Gagal dijalankan",
  "mcp.status.unreachable": "Tidak dapat dijangkau",
  "mcp.server.providerLimitNote":
    "Hanya Claude dan Codex. Server yang menentukan direktori kerja tidak tersedia untuk penyedia lain.",
  "mcp.server.runtimeDownloading":
    "Mengunduh runtime untuk menjalankan server STDIO. Server mungkin belum dapat dijalankan hingga unduhan selesai.",
  "mcp.server.runtimeDownloadingProgress":
    "Mengunduh runtime untuk menjalankan server STDIO ({percent}%). Server mungkin belum dapat dijalankan hingga unduhan selesai.",
  "mcp.server.runtimeDownloadFailed":
    "Gagal mengunduh runtime untuk menjalankan server STDIO. Server tetap dapat dijalankan jika Node tersedia di komputer ini.",
  "mcp.panel.saveFailed": "Gagal menyimpan perubahan tersebut.",
  "mcp.panel.noAnswer": "Server tersebut tidak merespons.",
  "mcp.panel.connectTitle": "Hubungkan ke MCP khusus",
  "mcp.panel.editTitle": "Edit server MCP",
  "mcp.panel.enable": "Aktifkan {name}",
  "mcp.panel.detailsTitle": "Detail",
  "mcp.panel.detailsDescription": "Beri nama server ini dan pilih cara OpenBot mengaksesnya.",
  "mcp.panel.transport": "Jenis koneksi",
  "mcp.panel.name": "Nama",
  "mcp.panel.namePlaceholder": "Nama server MCP",
  "mcp.panel.launchTitle": "Jalankan",
  "mcp.panel.command": "Perintah untuk menjalankan",
  "mcp.panel.commandDescription":
    "Masukkan nama program saja. Kolom ini tidak dibaca sebagai baris perintah. Masukkan kata seperti serve-sqlite di bagian Argumen di bawah.",
  "mcp.panel.arguments": "Argumen",
  "mcp.panel.argumentsDescription":
    "Masukkan satu argumen per baris, misalnya -y di satu baris dan nama paket di baris berikutnya. Jika jalur folder berisi spasi, masukkan seluruh jalur di satu baris.",
  "mcp.panel.addArgument": "Tambahkan argumen",
  "mcp.panel.argument": "Argumen {position}",
  "mcp.panel.removeArgument": "Hapus argumen {position}",
  "mcp.panel.environmentVariables": "Variabel lingkungan",
  "mcp.panel.addEnvironmentVariable": "Tambahkan variabel lingkungan",
  "mcp.panel.environmentVariableKey": "Kunci variabel lingkungan {position}",
  "mcp.panel.environmentVariableValue": "Nilai variabel lingkungan {position}",
  "mcp.panel.removeEnvironmentVariable": "Hapus variabel lingkungan {position}",
  "mcp.panel.passthrough": "Variabel lingkungan yang diteruskan",
  "mcp.panel.addVariable": "Tambah variabel",
  "mcp.panel.passthroughVariable": "Variabel yang diteruskan {position}",
  "mcp.panel.removePassthroughVariable": "Hapus variabel yang diteruskan {position}",
  "mcp.panel.workingDirectory": "Direktori kerja",
  "mcp.panel.workingDirectoryDescription":
    "Agen Claude dan Codex serta uji koneksi menjalankan server di sini. Kosongkan agar semua penyedia dapat menggunakan server ini. Penyedia lain tidak dapat mengatur direktori sehingga melewati server yang menentukan direktori.",
  "mcp.panel.endpointTitle": "Endpoint",
  "mcp.panel.endpointDescription": "Semua penyedia dapat menggunakan server MCP HTTP.",
  "mcp.panel.serverUrl": "URL server",
  "mcp.panel.headers": "Header",
  "mcp.panel.addHeader": "Tambah header",
  "mcp.panel.headerKey": "Kunci header {position}",
  "mcp.panel.headerValue": "Nilai header {position}",
  "mcp.panel.removeHeader": "Hapus header {position}",
  "mcp.panel.key": "Kunci",
  "mcp.panel.value": "Nilai",
  "mcp.panel.testTitle": "Uji",
  "mcp.panel.testDescription":
    "Menghubungkan satu kali dengan pengaturan ini dan melaporkan alat yang tersedia. Pengaturan server tidak disimpan.",
  "mcp.panel.testConnection": "Uji koneksi",
  "mcp.panel.notTested": "Belum diuji.",
  "mcp.panel.signIn": "Masuk",
  "mcp.panel.signOut": "Keluar",
  "mcp.panel.alreadySignedIn": "OpenBot sudah masuk ke {name}. Untuk masuk lagi, pilih “Keluar”, lalu “Masuk”.",
  "mcp.panel.cancelSignIn": "Batalkan proses masuk",
  "mcp.panel.useAddress": "Gunakan alamat ini",
  "mcp.panel.signInTo": "Masuk ke {name}",
  "mcp.panel.noSignInNeeded": "Anda tidak perlu masuk untuk menggunakan {name}. Layanan sudah siap digunakan.",
  "mcp.panel.signInWaiting": {
    other: "Selesaikan proses masuk di browser Anda. OpenBot berhenti menunggu setelah {count} menit.",
  },
  "mcp.panel.signInWaitingOn": {
    other: "Membuka halaman masuk di {host}. OpenBot berhenti menunggu setelah {count} menit.",
  },
  "mcp.panel.addSignInApp": "Tambahkan aplikasi untuk masuk",
  "mcp.panel.appTitle": "Aplikasi untuk masuk",
  "mcp.panel.appDescription":
    "Gunakan aplikasi OAuth yang Anda daftarkan ke penyedia server. OpenBot menggunakannya jika server tidak dapat mendaftarkan OpenBot secara otomatis. Kosongkan agar OpenBot dapat mendaftar sendiri.",
  "mcp.panel.appSaveFirst":
    "Simpan server ini terlebih dahulu. Setelah itu Anda dapat menambahkan aplikasi untuk masuk.",
  "mcp.panel.appUrlChanged":
    "Simpan URL server yang baru terlebih dahulu. Aplikasi untuk masuk terkait dengan URL yang disimpan.",
  "mcp.panel.appLoadFailed": "Gagal membaca aplikasi untuk masuk.",
  "mcp.panel.callbackUrl": "URL callback",
  "mcp.panel.callbackUrlDescription":
    "Tambahkan URL persis seperti ini ke daftar URL pengalihan yang diizinkan aplikasi.",
  "mcp.panel.callbackUrlOnHost":
    "{host} menggunakan browsernya sendiri untuk masuk, jadi URL ini ada di {host}. Tambahkan URL persis seperti ini ke daftar URL pengalihan yang diizinkan aplikasi.",
  "mcp.panel.callbackUrlUnavailable": "URL callback tidak tersedia.",
  "mcp.panel.copyCallbackUrl": "Salin URL callback",
  "mcp.panel.clientId": "ID klien",
  "mcp.panel.clientSecret": "Rahasia klien",
  "mcp.panel.clientSecretDescription": "Opsional. Hanya untuk aplikasi yang memiliki rahasia.",
  "mcp.panel.clientSecretSaved": "Rahasia tersimpan. Masukkan rahasia baru untuk menggantinya.",
  "mcp.panel.clientSecretRemoved": "Rahasia akan dihapus saat Anda menyimpan aplikasi.",
  "mcp.panel.removeClientSecret": "Hapus rahasia",
  "mcp.panel.scopes": "Cakupan",
  "mcp.panel.scopesDescription": "Opsional. Pisahkan setiap cakupan dengan spasi.",
  "mcp.panel.saveApp": "Simpan aplikasi",
  "mcp.panel.removeApp": "Hapus aplikasi",
  "mcp.panel.appSaved": "Aplikasi disimpan. Masuk untuk menggunakannya.",
  "mcp.panel.appRemoved": "Aplikasi dihapus.",
  "mcp.signIn.relayDescription":
    "Masuk di {page} melalui browser Anda. Setelah selesai, OpenBot mengirim data masuk ke {host}.",
  "mcp.signIn.relayOpenDescription":
    "Masuk di {page} melalui browser Anda. Setelah selesai, tempel alamat yang ditampilkan browser di sini. OpenBot lalu mengirim data masuk ke {host}.",
  "mcp.signIn.relayDeviceDescription":
    "Masuk di {page} melalui browser Anda dan selesaikan prosesnya di sana. {host} otomatis mendeteksi saat Anda masuk.",
  "mcp.signIn.relayOpen": "Buka halaman masuk",
  "mcp.signIn.relayCopy": "Salin tautan",
  "mcp.signIn.relayPasteHint":
    "Jika browser tidak kembali ke OpenBot, salin alamat yang ditampilkan dan tempel di sini.",
  "mcp.signIn.relayPasteRequired":
    "OpenBot tidak dapat mengambil data masuk dari browser secara otomatis. Setelah selesai, salin alamat yang ditampilkan browser dan tempel di sini.",
  "mcp.signIn.relayAddress": "Alamat browser",
  "mcp.signIn.relaySend": "Kirim",
  "mcp.panel.callbackUrlRelayed":
    "Halaman masuk terbuka di browser Anda dan OpenBot di komputer Anda mengirim data masuk ke {host}. Tambahkan URL persis seperti ini ke daftar URL pengalihan yang diizinkan aplikasi.",
  "mcp.installLink.title": "Tambahkan server MCP dari tautan",
  "mcp.installLink.refusedTitle": "OpenBot tidak dapat menggunakan tautan MCP ini",
  "mcp.installLink.description":
    "Aplikasi lain mengirim tautan ini. OpenBot mengisi formulir secara otomatis. OpenBot baru menyimpan data setelah Anda memeriksa isinya dan memilih Simpan.",
  "mcp.installLink.noServer":
    "Anda tidak memiliki izin untuk menambahkan server MCP ke server OpenBot Anda. Minta akses kepada admin server.",
  "mcp.installLink.server": "Server tujuan",
  "mcp.installLink.noticeTitle": "Data ini berasal dari tautan",
  "mcp.installLink.notice":
    "Aplikasi lain mengirim nama dan alamat ini. Periksa keduanya sebelum menyimpan. Hanya tambahkan server yang Anda percayai.",
  "mcp.installLink.refused.config": "Tautan ini rusak atau tidak lengkap.",
  "mcp.installLink.refused.name": "Nama dalam tautan tidak ada, terlalu panjang, atau sudah digunakan oleh OpenBot.",
  "mcp.installLink.refused.stdio":
    "Tautan ini meminta OpenBot menjalankan perintah. Melalui tautan, OpenBot hanya dapat menambahkan server MCP yang menggunakan HTTP.",
  "mcp.installLink.refused.transport":
    "Server ini menggunakan SSE. OpenBot hanya dapat terhubung ke server MCP yang menggunakan Streamable HTTP.",
  "mcp.installLink.refused.credentials":
    "Tautan ini berisi header atau variabel lingkungan. OpenBot tidak menerima kunci dari tautan. Server harus meminta pengguna untuk masuk.",
  "mcp.installLink.refused.url": "Alamat server dalam tautan bukan alamat http atau https yang valid.",
} as const satisfies PartialTranslation<typeof source>;
