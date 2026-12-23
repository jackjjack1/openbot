import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/app";

export const messages = {
  "error.app.externalLinkProtocol": "Hanya tautan HTTP(S) yang dapat dibuka di browser eksternal.",
  "error.app.notificationsUnsupported": "Sistem ini tidak mendukung notifikasi desktop.",
  "error.app.notificationSettingsMissing": "Sistem ini tidak memiliki halaman pengaturan notifikasi.",
  "error.app.notReady": "OpenBot belum siap.",
  "error.app.macSecureStorageUnavailable": "Penyimpanan aman macOS tidak tersedia.",
  "error.app.secretStorageUnavailable": "Penyimpanan rahasia sistem tidak tersedia.",
  "error.app.remoteIdentityUnavailable": "Identitas host jarak jauh tidak tersedia.",
  "error.app.iceServersMissing": "Signal jarak jauh belum memberikan server ICE.",
  "error.app.finishLocalTest": "Selesaikan uji lokal sebelum beralih layar.",
  "error.app.windowBlockedBySecuritySoftware":
    "Perangkat lunak keamanan di komputer ini mungkin memblokir jendela OpenBot. Di perangkat lunak keamanan Anda, misalnya Kaspersky, tambahkan OpenBot.exe sebagai aplikasi tepercaya. Lalu mulai ulang OpenBot.",
} as const satisfies PartialTranslation<typeof source>;
