import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/plugin";

export const messages = {
  "plugin.link.website": "Situs web",
  "plugin.link.privacyPolicy": "Kebijakan Privasi",
  "plugin.link.terms": "Ketentuan Layanan",
  "plugin.copyLink": "Salin tautan",
  "plugin.askPrompt": "Tanya {name}: {prompt}",
  "plugin.section.skills": "Keahlian",
  "plugin.section.information": "Informasi",
  "plugin.info.developer": "Pengembang",
  "plugin.info.category": "Kategori",
  "plugin.info.version": "Versi",
  "plugin.uninstallDialog.title": "Putuskan koneksi {name}?",
  "plugin.uninstallDialog.description":
    "Menghapus semua yang dipasang {name} di komputer ini. Hal lain di host dan agen ini tetap sama.",
  "plugin.uninstallDialog.confirm": "Putuskan koneksi",
  "plugin.uninstallDialog.appsLabel": "Aplikasi yang akan dihapus, {number}",
  "plugin.uninstallDialog.appsTitle": "Aplikasi yang dihapus dari host ini",
  "plugin.uninstallDialog.appsNote":
    "Alatnya tidak lagi tersedia dan OpenBot menghapus semua data masuk yang disimpan untuk aplikasi tersebut.",
  "plugin.uninstallDialog.skillsLabel": "Keahlian yang akan dihapus, {number}",
  "plugin.uninstallDialog.skillsTitle": "Keahlian yang dihapus dari {agentName}",
} as const satisfies PartialTranslation<typeof source>;
