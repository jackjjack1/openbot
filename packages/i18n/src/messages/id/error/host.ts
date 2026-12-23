import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/host";

export const messages = {
  "error.host.iceServersMissing": "Signal jarak jauh belum memberikan server ICE.",
  "error.host.keyRotationUnavailable": "Server ini tidak dapat mengubah kuncinya tanpa layanan akun.",
  "error.host.keyRotationRefused":
    "Layanan akun tidak menerima kunci server yang baru. Kunci saat ini tetap digunakan.",
  "error.host.webRtcNotConfigured": "Layanan host WebRTC belum dikonfigurasi.",
  "error.host.runtimeNotInstalled": "Runtime desktop jarak jauh belum terinstal.",
  "error.host.setupUnavailable": "Pengaturan izin tidak tersedia.",
  "error.host.accountChangedDuringUpdate": "Akun yang digunakan untuk masuk berubah saat server ini diperbarui.",
  "error.host.nameBeforePublish": "Beri nama OpenBot ini sebelum memublikasikannya.",
  "error.host.memberNotFound": "Anggota jarak jauh tidak ada.",
  "error.host.publishBeforeInvite": "Publikasikan OpenBot ini sebelum membuat undangan.",
  "error.host.teamAccessUnavailable": "Akses tim Anda tidak tersedia.",
  "error.host.ownerIdentityUnavailable": "Identitas pemilik host tidak tersedia.",
  "error.host.reserveAddressFailed": "Gagal mencadangkan alamat publik.",
  "error.host.publishFailed": "Gagal memublikasikan OpenBot ini.",
  "error.host.mobileConnectPublishFailed": "Gagal memublikasikan OpenBot ini untuk Koneksi ponsel.",
  "error.host.mobileConnectHostChanged": "Host Koneksi ponsel berubah. Coba lagi.",
  "error.host.mobileConnectHostMismatch": "Akun Anda memiliki kunci lain untuk server ini. Coba lagi.",
  "error.host.noServer": "Komputer ini tidak memiliki server yang dapat diubah.",
  "error.host.identityLocalOnly": "Nama dan logo server hanya dapat diubah di komputer yang menjalankannya.",
  "error.host.timezoneInvalid": "Zona waktu ini tidak dikenal.",
  "error.host.signalHomeUnknown": "Server Signal ini tidak tersedia.",
  "error.host.turnLimitInvalid": "Batas utas ini tidak valid.",
  "error.host.agentLimitInvalid": "Batas agen ini tidak valid.",
  "error.host.maintenanceInterrupted":
    "Pemeliharaan host terputus. Verifikasi aplikasi dan reset status host sebelum mencoba lagi.",
  "error.host.updateFailed":
    "Pembaruan host gagal saat {phase}. Periksa kepemilikan dan tanda tangan bundel, status penyewa, serta ruang disk yang tersedia sebelum mereset status.",
  "error.host.tenantsNotIdle": "Dalam dua jam, penyewa tidak pernah menganggur selama lima menit berturut-turut.",
  "error.host.tenantShutdownTimeout": "Waktu penonaktifan penyewa habis. Penggantian aplikasi belum dimulai.",
  "error.host.tenantHealthMissing":
    "Laporan kondisi penyewa tidak ada atau menunjukkan masalah setelah mulai ulang. Periksa sesi penyewa sebelum pembaruan berikutnya.",
  "error.host.sharedInstructionsInvalid": "Teks ini tidak valid atau terlalu panjang.",
  "error.host.personalityInvalid": "Gaya respons ini tidak dikenal.",
} as const satisfies PartialTranslation<typeof source>;
