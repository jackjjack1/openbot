import type { ChatColorPresetId } from "@openbot/brand/chat-colors";
import type { EmailErrorCode, EmailSecurity, EmailTemplateDesign } from "@openbot/contracts/ipc";
import type { MobileTextKey } from "@openbot/i18n/mobile";

export const EMAIL_ERROR_KEYS = {
  auth: "error.email.auth",
  "app-password": "error.email.appPassword",
  "oauth-only": "error.email.oauthOnly",
  network: "error.email.network",
  tls: "error.email.tls",
  timeout: "error.email.timeout",
  server: "error.email.server",
  keywords: "error.email.keywords",
  duplicate: "error.email.duplicate",
  missing: "error.email.missing",
  "too-large": "error.email.tooLarge",
  "files-gone": "error.email.filesGone",
  limit: "error.email.limit",
} as const satisfies Record<EmailErrorCode, MobileTextKey>;

export const EMAIL_DESIGN_KEYS = {
  banner: "mobile.emailAccounts.design.banner",
  card: "mobile.emailAccounts.design.card",
  letter: "mobile.emailAccounts.design.letter",
  editorial: "mobile.emailAccounts.design.editorial",
} as const satisfies Record<EmailTemplateDesign, MobileTextKey>;

export const EMAIL_SECURITY_KEYS = {
  tls: "mobile.emailAccounts.connect.tls",
  starttls: "mobile.emailAccounts.connect.starttls",
} as const satisfies Record<EmailSecurity, MobileTextKey>;

export const EMAIL_COLOR_KEYS = {
  red: "mobile.agent.appearance.hue.red",
  orange: "mobile.agent.appearance.hue.orange",
  yellow: "mobile.agent.appearance.hue.yellow",
  green: "mobile.agent.appearance.hue.green",
  cyan: "mobile.agent.appearance.hue.cyan",
  sky: "mobile.agent.appearance.hue.sky",
  blue: "mobile.agent.appearance.hue.blue",
  indigo: "mobile.agent.appearance.hue.indigo",
  violet: "mobile.agent.appearance.hue.violet",
  magenta: "mobile.agent.appearance.hue.magenta",
  pink: "mobile.agent.appearance.hue.pink",
} as const satisfies Record<ChatColorPresetId, MobileTextKey>;

export const EMAIL_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  gmail: "Gmail",
  icloud: "iCloud",
  yahoo: "Yahoo",
  aol: "AOL",
  fastmail: "Fastmail",
  zoho: "Zoho",
  gmx: "GMX",
  outlook: "Outlook",
  proton: "Proton",
  privateemail: "Private Email",
  ionos: "IONOS",
};
