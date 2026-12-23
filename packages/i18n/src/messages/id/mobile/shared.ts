import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/shared";

export const messages = {
  "mobile.shared.crop.choose": "Pilih",
  "mobile.shared.crop.label": "Pangkas foto",
  "mobile.shared.crop.hint": "Seret untuk memindahkan foto. Cubit untuk mengubah ukurannya.",
  "mobile.shared.splash.loading": "Memuat akun",
  "mobile.shared.photo.openFailed": "Gagal membuka foto ini. Coba lagi.",
  "mobile.shared.photo.tooLarge":
    "OpenBot gagal memperkecil foto ini hingga ukuran yang diperlukan. Pilih foto yang lebih sederhana.",
  "mobile.shared.save.changes": "Simpan perubahan",
  "mobile.shared.permission.openSettings": "Buka Pengaturan",
  "mobile.shared.permission.notNow": "Nanti saja",
  "mobile.shared.permission.camera.title": "Akses kamera nonaktif",
  "mobile.shared.permission.camera.body":
    "Izinkan OpenBot menggunakan kamera di Pengaturan untuk memindai kode dan mengambil foto.",
  "mobile.shared.permission.microphone.title": "Mikrofon nonaktif",
  "mobile.shared.permission.microphone.body":
    "Izinkan OpenBot menggunakan mikrofon di Pengaturan untuk mendikte dan berbicara.",
  "mobile.shared.permission.photos.title": "Akses foto nonaktif",
  "mobile.shared.permission.photos.body":
    "Izinkan OpenBot mengakses foto di Pengaturan untuk menyimpan dan melampirkan foto.",
  "mobile.shared.permission.notifications.title": "Notifikasi nonaktif",
  "mobile.shared.permission.notifications.body":
    "Aktifkan notifikasi OpenBot di Pengaturan untuk menerima balasan dan permintaan.",
  "mobile.shared.permission.location.title": "Akses lokasi nonaktif",
  "mobile.shared.permission.location.body":
    "Izinkan OpenBot mengakses lokasi di Pengaturan untuk membagikan lokasi Anda.",
  "mobile.shared.unavailable.permissionTitle": "Tidak tersedia untuk peran Anda",
  "mobile.shared.unavailable.permissionBody": "Tanyakan kepada pemilik atau admin server ini.",
  "mobile.shared.unavailable.updateTitle": "Server ini perlu diperbarui",
  "mobile.shared.unavailable.updateBody": "Perbarui OpenBot di server ini untuk menggunakan fitur ini di ponsel Anda.",
  "mobile.shared.unavailable.offlineTitle": "Server ini offline",
  "mobile.shared.unavailable.offlineBody": "Muncul saat server terhubung.",
} as const satisfies PartialTranslation<typeof source>;
