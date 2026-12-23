import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/marketplace";

export const messages = {
  "error.marketplace.timezoneInvalid": "Zona waktu lokal tidak valid.",
  "error.marketplace.installedAgentMissing": "Agen yang diinstal sudah tidak ada.",
  "error.marketplace.differentListing": "Agen lokal ini diinstal dari agen Marketplace yang berbeda.",
  "error.marketplace.marketplaceAvatarInvalid": "Avatar agen Marketplace tidak valid.",
  "error.marketplace.shareCardInvalid": "Kartu berbagi tidak valid.",
  "error.marketplace.cannotPublish": "Agen ini tidak dapat dipublikasikan.",
  "error.marketplace.templateName": { other: "Beri agen ini nama sepanjang 1 hingga {count} karakter." },
  "error.marketplace.templateRole": { other: "Peran melebihi {count} karakter. Persingkat peran." },
  "error.marketplace.templateNoInstructions": "Tambahkan instruksi ke agen ini sebelum memublikasikannya.",
  "error.marketplace.templateInstructions": { other: "Instruksi melebihi {count} karakter. Persingkat instruksi." },
  "error.marketplace.templateAvatar": "Avatar agen ini tidak valid. Pilih ulang di pengaturan agen.",
  "error.marketplace.templateSkills": {
    other: "Satu agen dapat memublikasikan hingga {count} keahlian. Hapus beberapa keahlian.",
  },
  "error.marketplace.templateLocalSkills": {
    other: "Satu agen dapat memublikasikan hingga {count} keahlian lokal. Hapus beberapa keahlian.",
  },
  "error.marketplace.templateSkill":
    "Keahlian “{name}” tidak dapat dipublikasikan. Periksa nama dan file SKILL.md-nya.",
  "error.marketplace.templateRoutines": {
    other: "Satu agen dapat memublikasikan hingga {count} rutinitas. Hapus beberapa rutinitas.",
  },
  "error.marketplace.templateRoutine": {
    other: "Rutinitas “{name}” memerlukan nama maksimal {count} karakter dan instruksi.",
  },
  "error.marketplace.templateRoutineNoName": "tanpa nama",
  "error.marketplace.templateTooLarge":
    "Agen ini terlalu besar untuk dipublikasikan. Persingkat instruksi, keahlian, atau rutinitasnya.",
  "error.marketplace.linkInvalid": "Tautan agen tidak valid.",
  "error.marketplace.changedSinceOpened":
    "Agen ini berubah setelah Anda membukanya. Buka kembali tautan untuk meninjau versi baru.",
  "error.marketplace.avatarInvalid": "Avatar agen tidak valid.",
  "error.marketplace.secretInName": "Hapus rahasia atau alamat email dari nama sebelum memublikasikan.",
  "error.marketplace.secretInTitle": "Hapus rahasia atau alamat email dari jabatan sebelum memublikasikan.",
  "error.marketplace.secretInInstructions": "Hapus rahasia atau alamat email dari instruksi sebelum memublikasikan.",
  "error.marketplace.secretInRoutine":
    "Hapus rahasia atau alamat email dari rutinitas “{name}” sebelum memublikasikan.",
  "error.marketplace.secretInSkill": "Hapus rahasia atau alamat email dari keahlian “{name}” sebelum memublikasikan.",
  "error.marketplace.savedSecretInName":
    "Salah satu kata dalam nama merupakan atau mengandung kata sandi atau rahasia lain yang disimpan OpenBot. Ubah kata atau rahasia itu, lalu publikasikan lagi.",
  "error.marketplace.savedSecretInTitle":
    "Salah satu kata dalam jabatan merupakan atau mengandung kata sandi atau rahasia lain yang disimpan OpenBot. Ubah kata atau rahasia itu, lalu publikasikan lagi.",
  "error.marketplace.savedSecretInInstructions":
    "Salah satu kata dalam instruksi merupakan atau mengandung kata sandi atau rahasia lain yang disimpan OpenBot. Ubah kata atau rahasia itu, lalu publikasikan lagi.",
  "error.marketplace.savedSecretInRoutine":
    "Salah satu kata dalam rutinitas “{name}” merupakan atau mengandung kata sandi atau rahasia lain yang disimpan OpenBot. Ubah kata atau rahasia itu, lalu publikasikan lagi.",
  "error.marketplace.savedSecretInSkill":
    "Salah satu kata dalam keahlian “{name}” merupakan atau mengandung kata sandi atau rahasia lain yang disimpan OpenBot. Ubah kata atau rahasia itu, lalu publikasikan lagi.",
  "error.marketplace.catalogLoadFailed": "Gagal memuat Marketplace. Coba lagi.",
  "error.marketplace.templateUnreadable":
    "Gagal membaca agen yang dibagikan ini. Pemiliknya mungkin sudah menghapusnya.",
} as const satisfies PartialTranslation<typeof source>;
