import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/notification";

export const messages = {
  "notification.needsInput": "Memerlukan masukan Anda.",
  "notification.needsApproval": "Memerlukan persetujuan Anda.",
  "notification.needsBrowserStep": "Anda perlu menyelesaikan satu langkah di browser.",
  "notification.waitsForSignIn": "Menunggu Anda masuk ke {provider}.",
  "notification.needsApprovalFor": "Memerlukan persetujuan Anda: {action}",
  "notification.finished": "Selesai bekerja.",
  "notification.workflowApproval": "Satu langkah menunggu persetujuan Anda.",
  "notification.workflowOutput": "Ada hasil baru dari alur kerja.",
  "notification.failed": "Berhenti karena kesalahan.",
  "notification.subagentFailed": "Subagen berhenti karena kesalahan.",
  "notification.subagentFailedFor": "Subagen berhenti karena kesalahan: {task}",
  "notification.channelTitle": "{agent} di {channel}",
  "notification.channelMessage": "Mengirim pesan.",
  "notification.usageLimit.title": "Akun {provider} mencapai batas",
  "notification.usageLimit.body": { other: "{count} agen menunggu. OpenBot akan mencoba lagi nanti." },
  "notification.usageLimit.bodyResets": { other: "{count} agen menunggu. Batas direset {reset}." },
  "notification.machineAlert.disk": "{server}: disk terisi {percent}",
  "notification.machineAlert.memory": "{server}: memori terpakai {percent}",
  "notification.machineAlert.cpu": "{server}: penggunaan CPU {percent}",
  "notification.machineAlert.body":
    "Penggunaan melebihi ambang peringatan {level}. Lihat Pengaturan server > Penyimpanan.",
  "notification.test": "Notifikasi berfungsi.",
  "notification.welcome": "OpenBot akan memberi tahu Anda di sini saat agen memerlukan bantuan Anda.",
  "notification.toast.region": "Notifikasi",
  "notification.toast.close": "Tutup notifikasi",
} as const satisfies PartialTranslation<typeof source>;
