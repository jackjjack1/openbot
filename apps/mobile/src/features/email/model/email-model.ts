import {
  type EmailAccount,
  type EmailFolder,
  type EmailFolderRole,
  type EmailMessage,
  type EmailMessageRef,
  type EmailOverview,
  type EmailPerson,
  type EmailRule,
  type EmailTag,
  type EmailThreadSummary,
  emailDraftsFolder,
} from "@openbot/contracts/ipc";
import type { AppFormat, MobileTextKey } from "@openbot/i18n/mobile";

export const EMAIL_SYSTEM_PLACES = ["inbox", "unread", "starred", "drafts", "sent", "archive"] as const;
export type EmailSystemPlace = (typeof EMAIL_SYSTEM_PLACES)[number];

export type EmailPlace =
  | { kind: EmailSystemPlace }
  | { kind: "folder"; accountId: string; path: string }
  | { kind: "tag"; tagId: string };

export const INBOX_PLACE: EmailPlace = { kind: "inbox" };

export const EMAIL_FILTERS = ["all", "unread", "attachments"] as const;
export type EmailFilter = (typeof EMAIL_FILTERS)[number];

export type EmailListItem = EmailThreadSummary & { key: string };

export const EMAIL_PLACE_NAMES = {
  inbox: "mobile.email.place.inbox",
  unread: "mobile.email.place.unread",
  starred: "mobile.email.place.starred",
  drafts: "mobile.email.place.drafts",
  sent: "mobile.email.place.sent",
  archive: "mobile.email.place.archive",
} as const satisfies Record<EmailSystemPlace, MobileTextKey>;

export const EMAIL_FILTER_NAMES = {
  all: "mobile.email.filter.all",
  unread: "mobile.email.filter.unread",
  attachments: "mobile.email.filter.attachments",
} as const satisfies Record<EmailFilter, MobileTextKey>;

export const FOLDER_ICONS = [
  "📁",
  "📥",
  "📤",
  "🗂️",
  "📌",
  "⭐",
  "❤️",
  "🔥",
  "💼",
  "🧾",
  "💰",
  "🏦",
  "📈",
  "🛒",
  "📦",
  "🚚",
  "✈️",
  "🏠",
  "🎓",
  "🩺",
  "🎉",
  "🎯",
  "🔒",
  "🌱",
] as const;

export const TAG_COLORS = [
  { name: "mobile.email.color.red", hue: 25 },
  { name: "mobile.email.color.orange", hue: 60 },
  { name: "mobile.email.color.yellow", hue: 95 },
  { name: "mobile.email.color.green", hue: 150 },
  { name: "mobile.email.color.teal", hue: 195 },
  { name: "mobile.email.color.blue", hue: 240 },
  { name: "mobile.email.color.purple", hue: 300 },
  { name: "mobile.email.color.pink", hue: 345 },
] as const satisfies ReadonlyArray<{ name: MobileTextKey; hue: number }>;

export function freeTagHue(used: readonly number[]): number {
  return (
    TAG_COLORS.find((color) => !used.includes(color.hue))?.hue ?? TAG_COLORS[used.length % TAG_COLORS.length]?.hue ?? 0
  );
}

function linearToSrgb(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

export function emailHueColor(hue: number, lightness = 0.74, chroma = 0.13): string {
  const angle = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(angle);
  const b = chroma * Math.sin(angle);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${channels.map((channel) => linearToSrgb(channel).toString(16).padStart(2, "0")).join("")}`;
}

export function emailKey(accountId: string, id: string): string {
  return `${accountId}\u001f${id}`;
}

export function hueOf(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

export function senderName(person: EmailPerson): string {
  return person.name.trim() || person.address;
}

export function initials(name: string): string {
  return name
    .split(/\s+/u)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const GREETING = /^(hi|hello|hey|dear)\b[^.!?]*,$/iu;

const OUTLOOK_CONDITION =
  /(?:<!--|<)!?\[if\s+[^\]<>\n]*\bmso\b[^\]<>\n]*\]>(?:<!-->)?|(?:<!--)?(?:<!|<!--)\[endif\](?:--)?>/giu;

function paragraphsOf(text: string): string[] {
  return text
    .replace(OUTLOOK_CONDITION, "")
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

export function snippetOf(text: string): string {
  return paragraphsOf(text)
    .filter((paragraph, index) => index > 0 || !GREETING.test(paragraph))
    .join(" ")
    .replace(/\s+/gu, " ");
}

export function sameName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

export function samePlace(left: EmailPlace, right: EmailPlace): boolean {
  if (left.kind === "folder" && right.kind === "folder")
    return left.accountId === right.accountId && left.path === right.path;
  if (left.kind === "tag" && right.kind === "tag") return left.tagId === right.tagId;
  return left.kind === right.kind;
}

export function roleFolder(
  overview: EmailOverview,
  accountId: string,
  ...roles: EmailFolderRole[]
): EmailFolder | undefined {
  for (const role of roles) {
    const found = overview.folders.find((folder) => folder.accountId === accountId && folder.role === role);
    if (found) return found;
  }
  return undefined;
}

const PLACE_ROLES: Record<EmailSystemPlace, EmailFolderRole[]> = {
  inbox: ["inbox"],
  unread: ["inbox"],
  starred: ["flagged"],
  drafts: ["drafts"],
  sent: ["sent"],
  archive: ["archive", "all"],
};

const TAGGED_ROLES: ReadonlySet<EmailFolderRole | null> = new Set([null, "inbox", "archive"]);

function taggedSources(overview: EmailOverview, accountId: string): EmailFolder[] {
  const all = roleFolder(overview, accountId, "all");
  if (all?.selectable) return [all];
  return overview.folders.filter(
    (folder) => folder.accountId === accountId && folder.selectable && TAGGED_ROLES.has(folder.role),
  );
}

export function placeSources(overview: EmailOverview, place: EmailPlace): EmailFolder[] {
  if (place.kind === "folder") {
    const folder = overview.folders.find(
      (entry) => entry.accountId === place.accountId && entry.path === place.path && entry.selectable,
    );
    return folder ? [folder] : [];
  }
  const accounts = overview.accounts;
  if (place.kind === "tag") return accounts.flatMap((account) => taggedSources(overview, account.id));
  if (place.kind === "starred")
    return accounts.flatMap((account) => {
      const flagged = roleFolder(overview, account.id, "flagged");
      return flagged?.selectable ? [flagged] : taggedSources(overview, account.id);
    });
  if (place.kind === "drafts")
    return accounts.flatMap((account) => {
      const drafts = emailDraftsFolder(overview.folders, account.id);
      return drafts ? [drafts] : [];
    });
  const roles = PLACE_ROLES[place.kind];
  return accounts.flatMap((account) => {
    const found = roleFolder(overview, account.id, ...roles);
    return found?.selectable ? [found] : [];
  });
}

export function placeExists(overview: EmailOverview, place: EmailPlace): boolean {
  if (place.kind === "folder")
    return overview.folders.some((folder) => folder.accountId === place.accountId && folder.path === place.path);
  if (place.kind === "tag") return overview.tags.some((tag) => tag.id === place.tagId);
  return true;
}

export function placeMatches(place: EmailPlace, item: EmailListItem, kept: string | null): boolean {
  if (place.kind === "unread") return item.unread || item.key === kept;
  if (place.kind === "starred") return item.starred;
  if (place.kind === "tag") return item.tagIds.includes(place.tagId);
  return true;
}

export function filterMatches(filter: EmailFilter, item: EmailListItem, kept: string | null): boolean {
  if (filter === "unread") return item.unread || item.key === kept;
  if (filter === "attachments") return item.attachments;
  return true;
}

export function accountById(overview: EmailOverview | null, accountId: string): EmailAccount | undefined {
  return overview?.accounts.find((account) => account.id === accountId);
}

export function folderOf(overview: EmailOverview | null, accountId: string, path: string): EmailFolder | undefined {
  return overview?.folders.find((folder) => folder.accountId === accountId && folder.path === path);
}

export function ruleOf(overview: EmailOverview | null, accountId: string, address: string): EmailRule | undefined {
  const lower = address.toLowerCase();
  return overview?.rules.find((rule) => rule.accountId === accountId && rule.address.toLowerCase() === lower);
}

function rankOf(order: readonly string[]): ReadonlyMap<string, number> {
  return new Map(order.map((id, index) => [id, index]));
}

function inOrder<T>(
  items: readonly T[],
  rank: ReadonlyMap<string, number>,
  key: (item: T) => string,
  name: (item: T) => string,
) {
  return [...items].sort((left, right) => {
    const leftRank = rank.get(key(left)) ?? Number.MAX_SAFE_INTEGER;
    const rightRank = rank.get(key(right)) ?? Number.MAX_SAFE_INTEGER;
    return leftRank === rightRank ? name(left).localeCompare(name(right)) : leftRank - rightRank;
  });
}

export function sortedTags(overview: EmailOverview | null): EmailTag[] {
  return inOrder(
    overview?.tags ?? [],
    rankOf(overview?.order?.tags ?? []),
    (tag) => tag.id,
    (tag) => tag.name,
  );
}

export function tagsOf(overview: EmailOverview | null, tagIds: readonly string[]): EmailTag[] {
  return sortedTags(overview).filter((tag) => tagIds.includes(tag.id));
}

export function movedTo<T>(items: readonly T[], item: T, index: number): T[] {
  const rest = items.filter((entry) => entry !== item);
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, item);
  return rest;
}

export interface EmailFolderEntry {
  folder: EmailFolder;
  parent: string | null;
  depth: number;
}

export function folderTree(overview: EmailOverview | null, accountId: string, withDrafts: boolean): EmailFolderEntry[] {
  const folders = (overview?.folders ?? []).filter((folder) => folder.accountId === accountId);
  const byPath = new Map(folders.map((folder) => [folder.path, folder]));
  const drafts = withDrafts ? emailDraftsFolder(folders, accountId)?.path : undefined;
  const custom = folders.filter((folder) => folder.role === null && folder.path !== drafts);
  const shown = new Set<string>();
  for (const folder of custom) {
    if (!folder.selectable) continue;
    let current: EmailFolder | undefined = folder;
    while (current && current.role === null && !shown.has(current.path)) {
      shown.add(current.path);
      current = current.parentPath === null ? undefined : byPath.get(current.parentPath);
    }
  }
  const parentOf = (folder: EmailFolder): string | null => {
    let path = folder.parentPath;
    while (path !== null) {
      if (shown.has(path)) return path;
      path = byPath.get(path)?.parentPath ?? null;
    }
    return null;
  };
  const childrenByParent = new Map<string | null, EmailFolder[]>();
  for (const folder of custom) {
    if (!shown.has(folder.path)) continue;
    const parent = parentOf(folder);
    const children = childrenByParent.get(parent);
    if (children) children.push(folder);
    else childrenByParent.set(parent, [folder]);
  }
  const rank = rankOf(
    (overview?.order?.folders ?? []).filter((place) => place.accountId === accountId).map((place) => place.path),
  );
  const list: EmailFolderEntry[] = [];
  const walk = (parent: string | null, depth: number) => {
    const entries = childrenByParent.get(parent);
    if (!entries) return;
    const children = inOrder(
      entries,
      rank,
      (folder) => folder.path,
      (folder) => folder.name,
    );
    for (const folder of children) {
      list.push({ folder, parent, depth });
      walk(folder.path, depth + 1);
    }
  };
  walk(null, 0);
  return list;
}

export function folderDelimiter(overview: EmailOverview | null, accountId: string): string {
  for (const folder of overview?.folders ?? []) {
    const parent = folder.parentPath;
    if (folder.accountId !== accountId || parent === null) continue;
    if (!folder.path.startsWith(parent) || !folder.path.endsWith(folder.name)) continue;
    const between = folder.path.slice(parent.length, folder.path.length - folder.name.length);
    if (between.length === 1) return between;
  }
  return "";
}

export function folderLabel(overview: EmailOverview | null, accountId: string, path: string): string {
  const folders = overview?.folders ?? [];
  const names: string[] = [];
  let current = folders.find((folder) => folder.accountId === accountId && folder.path === path);
  while (current) {
    if (current.role === null || current.role === "inbox") names.unshift(current.name);
    const parent: string | null = current.parentPath;
    current =
      parent === null ? undefined : folders.find((folder) => folder.accountId === accountId && folder.path === parent);
  }
  return names.join(" / ");
}

export function isDraftsFolder(overview: EmailOverview | null, accountId: string, path: string): boolean {
  return overview !== null && emailDraftsFolder(overview.folders, accountId)?.path === path;
}

export function inboxUnread(overview: EmailOverview | null): number {
  return (overview?.folders ?? []).reduce((sum, folder) => (folder.role === "inbox" ? sum + folder.unread : sum), 0);
}

export function draftCount(overview: EmailOverview | null): number {
  if (!overview) return 0;
  return overview.accounts.reduce(
    (sum, account) => sum + (emailDraftsFolder(overview.folders, account.id)?.total ?? 0),
    0,
  );
}

export function sentMessages(messages: readonly EmailMessage[]): EmailMessage[] {
  return messages.filter((message) => message.draft !== true);
}

export interface EmailThreadFile {
  key: string;
  ref: EmailMessageRef;
  part: string;
  name: string;
  size: number;
  type: string;
}

export function messageFiles(message: EmailMessage): EmailThreadFile[] {
  return message.attachments.map((file, index) => ({
    key: `${message.ref.folderPath}\u001f${message.ref.uid}\u001f${file.part ?? index}\u001f${file.name}`,
    ref: message.ref,
    part: file.part ?? "",
    name: file.name,
    size: file.size,
    type: file.type,
  }));
}

export interface EmailSender {
  address: string;
  name: string;
  count: number;
}

export function sendersOf(threads: readonly EmailListItem[]): EmailSender[] {
  const entries = new Map<string, EmailSender>();
  for (const thread of threads) {
    const address = thread.from.address.toLowerCase();
    const entry = entries.get(address);
    if (entry) entry.count += 1;
    else entries.set(address, { address, name: senderName(thread.from), count: 1 });
  }
  return [...entries.values()].sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
}

export function filteredSenders(
  threads: readonly EmailListItem[],
  filter: EmailFilter,
  kept: string | null,
): EmailSender[] {
  return sendersOf(threads.filter((entry) => filterMatches(filter, entry, kept)));
}

export function senderLabelIn(threads: readonly EmailListItem[], address: string): string {
  const lower = address.toLowerCase();
  const found = threads.find((entry) => entry.from.address.toLowerCase() === lower);
  return found ? senderName(found.from) : address;
}

const SHARED_MAIL_NAMES: ReadonlySet<string> = new Set([
  "126",
  "163",
  "aol",
  "btinternet",
  "fastmail",
  "gmail",
  "gmx",
  "googlemail",
  "hey",
  "hotmail",
  "icloud",
  "interia",
  "laposte",
  "libero",
  "live",
  "mac",
  "mail",
  "me",
  "msn",
  "naver",
  "o2",
  "onet",
  "outlook",
  "pm",
  "posteo",
  "proton",
  "protonmail",
  "qq",
  "rambler",
  "rocketmail",
  "seznam",
  "t-online",
  "tuta",
  "tutanota",
  "web",
  "wp",
  "yahoo",
  "yandex",
  "ymail",
  "zoho",
]);

const PRIVATE_TOP_LEVELS: ReadonlySet<string> = new Set([
  "arpa",
  "corp",
  "example",
  "home",
  "internal",
  "intranet",
  "invalid",
  "lan",
  "local",
  "localdomain",
  "localhost",
  "test",
]);

const REGIONAL_SECOND_LEVELS: ReadonlySet<string> = new Set([
  "ac",
  "co",
  "com",
  "edu",
  "gov",
  "ne",
  "net",
  "or",
  "org",
]);

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const TOP_LEVEL = /^[a-z]{2,63}$/u;

function publicLabels(domain: string): string[] | null {
  const labels = domain.split(".");
  const top = labels.at(-1) ?? "";
  if (labels.length < 2 || !labels.every((label) => HOST_LABEL.test(label))) return null;
  return TOP_LEVEL.test(top) && !PRIVATE_TOP_LEVELS.has(top) ? labels : null;
}

function siteLabels(labels: string[]): string[] | null {
  const regional = (labels.at(-1) ?? "").length === 2 && REGIONAL_SECOND_LEVELS.has(labels.at(-2) ?? "");
  if (regional && labels.length < 3) return null;
  return labels.slice(regional ? -3 : -2);
}

function senderSiteIcons(address: string): string[] {
  const labels = publicLabels(address.slice(address.lastIndexOf("@") + 1));
  const site = labels ? siteLabels(labels) : null;
  if (!labels || !site || SHARED_MAIL_NAMES.has(site[0] ?? "")) return [];
  const host = site.join(".");
  return [`https://${host}/apple-touch-icon.png`, `https://${host}/favicon.ico`];
}

export type SenderPictures = (address: string) => readonly string[];

export function senderPictures(avatars: ReadonlyMap<string, string>, remoteContent: boolean): SenderPictures {
  const known = new Map<string, readonly string[]>();
  return (address) => {
    const wanted = address.trim().toLowerCase();
    const saved = known.get(wanted);
    if (saved) return saved;
    const avatar = avatars.get(wanted);
    const own = avatar ? [avatar] : [];
    const pictures = remoteContent ? [...own, ...senderSiteIcons(wanted)] : own;
    known.set(wanted, pictures);
    return pictures;
  };
}

export function folderDeletable(overview: EmailOverview | null, folder: EmailFolder, withDrafts: boolean): boolean {
  return (
    folder.total === 0 &&
    !folderTree(overview, folder.accountId, withDrafts).some((entry) => entry.parent === folder.path)
  );
}

export function refsParam(refs: readonly EmailMessageRef[]): string {
  return JSON.stringify(refs.map((ref) => ({ folderPath: ref.folderPath, uid: ref.uid })));
}

const WEEK_MS = 6 * 24 * 60 * 60 * 1000;

export function emailRowTime(at: string, format: AppFormat, now = new Date()): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === now.toDateString()) return format.date(date, { hour: "2-digit", minute: "2-digit" });
  if (now.getTime() - date.getTime() < WEEK_MS && date <= now) return format.date(date, { weekday: "short" });
  return date.getFullYear() === now.getFullYear()
    ? format.date(date, { month: "short", day: "numeric" })
    : format.date(date, { month: "short", day: "numeric", year: "numeric" });
}

export function emailFullTime(at: string, format: AppFormat): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  return format.date(date, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function keyedParagraphs(text: string): { key: string; text: string }[] {
  const seen = new Map<string, number>();
  return paragraphsOf(text).map((paragraph) => {
    const count = (seen.get(paragraph) ?? 0) + 1;
    seen.set(paragraph, count);
    return { key: `${count}\u001f${paragraph}`, text: paragraph };
  });
}
