import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.managementFailed":
    "OpenBot gagal memperbarui akses MCP. Periksa nama koneksi, izin, dan batas, lalu coba lagi.",
  "error.mcp.publicAddressUnavailable": "Alamat HTTPS publik belum siap. Coba lagi dalam satu menit.",
  "error.mcp.linkOwner":
    "Server ini tidak dapat ditautkan. Pastikan keduanya dipublikasikan ke akun pemilik yang sama.",
  "error.mcp.linkCheckFailed": "OpenBot tidak dapat memeriksa akun server. Coba lagi nanti.",
  "error.mcp.linkUnavailable":
    "Server ini tidak dapat ditautkan dengan server lain. Publikasikan ke akun Anda terlebih dahulu.",
  "error.mcp.linkCallNotSent":
    "Panggilan tidak dijalankan karena server ini tidak dapat terhubung ke server yang tertaut. Aman untuk mencoba lagi. Jika terus terjadi, pastikan server lain sedang online dan masih tertaut di “Tautan server”.",
  "error.mcp.linkCallUnconfirmed":
    "Jawaban dari server yang tertaut tidak sampai. Tindakan mungkin sudah selesai. Periksa hasilnya terlebih dahulu. Jika belum dijalankan, ulangi panggilan dengan requestId yang sama.",
  "error.mcp.linkCallUnlinked":
    "Panggilan tidak dijalankan karena server lain tidak lagi tertaut dengan server ini. Seseorang dapat mengaktifkan kembali tautan di “Tautan server”.",
  "error.mcp.linkDataTooLarge":
    "Permintaan atau jawabannya terlalu besar untuk tautan server. Kirim atau baca lebih sedikit data dalam satu panggilan. Jika panggilan membuat perubahan, periksa hasilnya terlebih dahulu.",
  "error.mcp.redirectByName": "Alamat ini tidak dapat dijangkau melalui namanya.",
  "error.mcp.redirectNotSignIn": "Alamat ini bukan bagian dari proses masuk.",
  "error.mcp.redirectRefused": "Proses masuk ditolak. Kembali ke OpenBot dan coba lagi.",
  "error.mcp.redirectNoSignIn": "Proses masuk ini sudah tidak aktif. Kembali ke OpenBot dan mulai lagi proses masuk.",
  "error.mcp.redirectNotWaiting":
    "OpenBot di komputer ini tidak sedang menunggu proses masuk ini. Jika Anda memulainya di aplikasi web OpenBot, di aplikasi ponsel, atau di komputer lain, salin alamat lengkap halaman ini dari bilah alamat dan tempelkan di jendela masuk di sana. Jika Anda memulainya di komputer ini, kembali ke OpenBot dan mulai lagi proses masuk.",
  "error.mcp.redirectSignedIn": "OpenBot sudah masuk. Anda dapat menutup jendela ini.",
  "error.mcp.redirectNotSaved": "Proses masuk tidak selesai. Kembali ke OpenBot untuk melihat penyebabnya.",
  "error.mcp.signInFileUnreadable": "File data masuk MCP tidak dapat dibaca.",
  "error.mcp.signInFileTooLarge": "File data masuk MCP terlalu besar.",
  "error.mcp.unsupported": "Server ini tidak mendukung server MCP.",
  "error.mcp.signInOnHost": "Anda hanya dapat masuk ke server MCP melalui OpenBot di komputer host.",
  "error.mcp.signInPageOnServer":
    "Halaman masuk ini hanya terbuka di server. Minta pemilik atau admin server untuk masuk.",
  "error.mcp.signInPageOnServerSwitch":
    "Halaman masuk ini hanya terbuka di server. Beralihlah ke server ini, lalu pilih Masuk lagi.",
  "error.mcp.signInAppUnsupported": "Server ini tidak mendukung aplikasi masuk. Perbarui OpenBot di host.",
  "error.mcp.redirectRelayed": "OpenBot telah mengirim data masuk ke server. Anda dapat menutup jendela ini.",
  "error.mcp.relayEnded": "Proses masuk ini telah berakhir. Mulai lagi.",
  "error.mcp.signInLinkNotReady": "Halaman masuk belum terbuka. Coba lagi sebentar lagi.",
  "error.mcp.relayNoState":
    "Halaman masuk server tidak melindungi alamat kembalinya sehingga OpenBot tidak membukanya di komputer ini.",
  "error.mcp.relayAddressInvalid": "Ini bukan alamat akhir proses masuk ini. Salin alamat lengkap dari browser.",
} as const satisfies PartialTranslation<typeof source>;
