import {
  EMAIL_LIMITS,
  type EmailApplyResult,
  type EmailChange,
  type EmailErrorCode,
  type EmailFolder,
  type EmailListInput,
  type EmailListPage,
  type EmailMessage,
  type EmailMessageRef,
  type EmailOverview,
  type EmailSyncStatus,
  type EmailTag,
  type EmailThreadSummary,
  emailDomainCovers,
} from "@openbot/contracts/ipc";
import { createStore, type StoreApi } from "zustand/vanilla";
import { EMAIL_ERROR_KEYS } from "@/features/email/accounts/email-account-text";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { subscribeEmailEvents } from "@/features/email/model/email-events";
import { currentText } from "@/shared/lib/text";
import {
  accountById,
  type EmailFilter,
  type EmailListItem,
  type EmailPlace,
  type EmailSender,
  emailKey,
  filterMatches,
  folderLabel,
  INBOX_PLACE,
  placeExists,
  placeMatches,
  placeSources,
  roleFolder,
  ruleOf,
  senderName,
  sendersOf,
} from "./email-model";

const NOTICE_MS = 5_000;
const CHANGE_DELAY_MS = 200;
const SEARCH_DELAY_MS = 300;
const PLACE_CACHE_SIZE = 30;
const THREAD_CACHE_SIZE = 40;
const THREAD_FRESH_MS = 5 * 60_000;
const PLACE_FRESH_MS = 15_000;
const MAILBOX_MEMORY = 4;
const WARM_PLACES = ["inbox", "unread", "starred", "sent", "archive"] as const;

interface MailboxToast {
  label: string;
  description?: string;
  variant?: "default" | "success" | "warning" | "danger";
  duration?: number | "persistent";
}

export interface MailboxNotice {
  id: number;
  label: string;
  undo?: () => void;
}

export interface MailboxToaster {
  show: (id: string, toast: MailboxToast) => void;
  hide: (id: string) => void;
}

interface MailboxLink {
  host: MobileEmailHost | null;
  drafts: boolean;
  sync: boolean;
  toaster: MailboxToaster | null;
  refreshOverview: () => void;
}

interface EmailOpenThread {
  key: string;
  messages: EmailMessage[];
}

export interface MailboxState {
  notice: MailboxNotice | null;
  overview: EmailOverview | null;
  place: EmailPlace;
  query: string;
  filter: EmailFilter;
  sender: string | null;
  threads: EmailListItem[];
  loading: boolean;
  failed: boolean;
  more: boolean;
  keptUnread: string | null;
  updatedAt: number | null;
  thread: EmailOpenThread | null;
  threadLoading: boolean;
  threadFailed: boolean;
  editing: boolean;
  collapsed: string[];
  sync: readonly EmailSyncStatus[];
}

interface Source {
  accountId: string;
  folderPath: string;
  next: number | null;
}

interface CachedPlace {
  threads: EmailListItem[];
  sources: Source[];
  at: number;
}

interface CachedThread {
  refs: string;
  at: number;
  messages: EmailMessage[];
}

interface PendingEdit {
  key: string;
  hide: boolean;
  edit: (item: EmailListItem) => EmailListItem;
}

interface OverviewEdit {
  apply: (overview: EmailOverview) => void;
  settled: boolean;
}

interface MovedGroup {
  accountId: string;
  folderPath: string;
  refs: EmailMessageRef[];
}

interface Relocation {
  saved: EmailListItem[];
  done: Promise<MovedGroup[] | null | "incomplete">;
}

export type EmailRefreshResult = "updated" | "failed" | "superseded";

type LoadMode = "reset" | "refresh" | "more";

export interface EmailMailbox {
  store: StoreApi<MailboxState>;
  clear: () => void;
  link: (next: Partial<MailboxLink>) => void;
  retain: () => () => void;
  receiveOverview: (overview: EmailOverview | undefined) => void;
  setPlace: (place: EmailPlace) => void;
  setQuery: (query: string) => void;
  setFilter: (filter: EmailFilter) => void;
  setSender: (address: string | null) => void;
  clearFilters: () => void;
  setEditing: (editing: boolean) => void;
  toggleCollapsed: (id: string) => void;
  loadMore: () => void;
  refresh: () => Promise<EmailRefreshResult>;
  retry: () => void;
  cachedMessages: (target: EmailListItem) => EmailMessage[] | undefined;
  prefetchThread: (target: EmailListItem) => Promise<EmailMessage[] | undefined> | undefined;
  openThread: (key: string) => () => void;
  reloadThread: (key: string) => void;
  item: (key: string) => EmailListItem | undefined;
  knownSenders: (accountId: string) => EmailSender[];
  setFlags: (key: string, change: { seen?: boolean; flagged?: boolean }) => void;
  setTag: (key: string, tagId: string, on: boolean) => void;
  move: (key: string, folderPath: string) => void;
  archive: (key: string) => void;
  fileSender: (accountId: string, address: string, folderPath: string | null) => void;
  createFolder: (accountId: string, parentPath: string | null, name: string) => Promise<string | null>;
  renameFolder: (accountId: string, path: string, name: string) => Promise<string | null>;
  deleteFolder: (accountId: string, path: string) => void;
  setFolderIcon: (accountId: string, path: string, icon: string | null) => void;
  markFolderRead: (accountId: string, path: string) => void;
  createTag: (name: string, hue: number) => Promise<string | null>;
  updateTag: (tagId: string, change: { name?: string; hue?: number }) => Promise<string | null>;
  deleteTag: (tagId: string) => void;
  reorderTags: (tagIds: string[]) => void;
  reorderFolders: (accountId: string, paths: string[]) => void;
  failed: (error: unknown) => void;
}

function remember<V>(cache: Map<string, V>, key: string, value: V, limit: number): void {
  cache.delete(key);
  cache.set(key, value);
  for (const oldest of cache.keys()) {
    if (cache.size <= limit) break;
    cache.delete(oldest);
  }
}

function recall<V>(cache: Map<string, V>, key: string): V | undefined {
  const value = cache.get(key);
  if (value === undefined) return undefined;
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function refsId(refs: readonly EmailMessageRef[]): string {
  return JSON.stringify(refs.map((ref) => [ref.folderPath, ref.uid]));
}

function toItem(summary: EmailThreadSummary): EmailListItem {
  return { ...summary, key: emailKey(summary.accountId, summary.id) };
}

function newestFirst(items: Iterable<EmailListItem>): EmailListItem[] {
  const byKey = new Map<string, EmailListItem>();
  for (const item of items) if (!byKey.has(item.key)) byKey.set(item.key, item);
  return [...byKey.values()].sort((left, right) => Date.parse(right.at) - Date.parse(left.at));
}

function inSource(item: EmailListItem, source: Source): boolean {
  return item.accountId === source.accountId && item.folderPath === source.folderPath;
}

function refreshedSource(
  current: readonly EmailListItem[],
  source: Source,
  page: EmailListPage,
): { items: EmailListItem[]; next: number | null } {
  const fresh = page.threads.map(toItem);
  if (page.next === null) return { items: fresh, next: null };
  const oldest = Math.min(...fresh.map((item) => Date.parse(item.at)));
  const freshKeys = new Set(fresh.map((item) => item.key));
  const kept = current.filter(
    (item) => inSource(item, source) && !freshKeys.has(item.key) && Date.parse(item.at) < oldest,
  );
  return { items: [...fresh, ...kept], next: kept.length > 0 ? source.next : page.next };
}

function listInput(source: Source, query: string, before: number | null, place: EmailPlace): EmailListInput {
  const input: EmailListInput = { accountId: source.accountId, folderPath: source.folderPath };
  if (query !== "") input.query = query;
  if (before !== null) input.before = before;
  if (place.kind === "tag") input.tagId = place.tagId;
  if (place.kind === "starred" || place.kind === "unread") input.flag = place.kind;
  return input;
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < list.length; index += size) result.push(list.slice(index, index + size));
  return result;
}

function cloneOverview(overview: EmailOverview): EmailOverview {
  return {
    ...overview,
    accounts: overview.accounts.map((account) => ({ ...account })),
    folders: overview.folders.map((folder) => ({ ...folder })),
    tags: overview.tags.map((tag) => ({ ...tag })),
    rules: overview.rules.map((rule) => ({ ...rule })),
    ...(overview.order
      ? {
          order: {
            tags: [...overview.order.tags],
            folders: overview.order.folders.map((place) => ({ ...place })),
          },
        }
      : {}),
  };
}

function countIn(overview: EmailOverview, accountId: string, path: string, unread: number, total: number): void {
  const folder = overview.folders.find((entry) => entry.accountId === accountId && entry.path === path);
  if (!folder) return;
  folder.unread = Math.max(0, folder.unread + unread);
  folder.total = Math.max(0, folder.total + total);
}

function withoutFolder(overview: EmailOverview, accountId: string, path: string): void {
  const removed = new Set([path]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of overview.folders)
      if (
        folder.accountId === accountId &&
        folder.parentPath !== null &&
        removed.has(folder.parentPath) &&
        !removed.has(folder.path)
      ) {
        removed.add(folder.path);
        grew = true;
      }
  }
  overview.folders = overview.folders.filter((folder) => folder.accountId !== accountId || !removed.has(folder.path));
}

function editFolder(overview: EmailOverview, accountId: string, path: string, edit: (folder: EmailFolder) => void) {
  const folder = overview.folders.find((entry) => entry.accountId === accountId && entry.path === path);
  if (folder) edit(folder);
}

function editTag(overview: EmailOverview, tagId: string, edit: (tag: EmailTag) => void) {
  const tag = overview.tags.find((entry) => entry.id === tagId);
  if (tag) edit(tag);
}

function archivePath(overview: EmailOverview, accountId: string): string | null {
  return overview.folders.find((entry) => entry.accountId === accountId && entry.role === "archive")?.path ?? null;
}

function accountsKey(overview: EmailOverview | null): string {
  return (overview?.accounts ?? [])
    .map(
      (account) => `${account.id}\u001f${account.address}\u001f${account.aliases.join(",")}\u001f${account.catchAll}`,
    )
    .join("\u001e");
}

function sameItem(left: EmailListItem, right: EmailListItem): boolean {
  return (
    left.unread === right.unread &&
    left.starred === right.starred &&
    left.count === right.count &&
    left.at === right.at &&
    left.subject === right.subject &&
    left.preview === right.preview &&
    left.folderPath === right.folderPath &&
    left.attachments === right.attachments &&
    left.tagIds.join("\u001f") === right.tagIds.join("\u001f") &&
    refsId(left.refs) === refsId(right.refs) &&
    left.sentRecipient?.address === right.sentRecipient?.address &&
    left.sentRecipient?.name === right.sentRecipient?.name &&
    left.from.address === right.from.address &&
    left.from.name === right.from.name
  );
}

function reconciled(previous: EmailListItem[], next: EmailListItem[]): EmailListItem[] {
  let byKey: Map<string, EmailListItem> | undefined;
  const items = next.map((item, index) => {
    let old: EmailListItem | undefined = previous[index];
    if (old?.key !== item.key) {
      byKey ??= new Map(previous.map((entry) => [entry.key, entry]));
      old = byKey.get(item.key);
    }
    return old && (old === item || sameItem(old, item)) ? old : item;
  });
  return items.length === previous.length && items.every((item, index) => item === previous[index]) ? previous : items;
}

const INITIAL: MailboxState = {
  notice: null,
  overview: null,
  place: INBOX_PLACE,
  query: "",
  filter: "all",
  sender: null,
  threads: [],
  loading: false,
  failed: false,
  more: false,
  keptUnread: null,
  updatedAt: null,
  thread: null,
  threadLoading: false,
  threadFailed: false,
  editing: false,
  collapsed: [],
  sync: [],
};

function createMailbox(serverId: string): EmailMailbox {
  const store = createStore<MailboxState>(() => ({ ...INITIAL }));
  const get = store.getState;
  const set = store.setState;
  let link: MailboxLink = { host: null, drafts: false, sync: false, toaster: null, refreshOverview: () => {} };
  let rawOverview: EmailOverview | null = null;
  const overviewEdits: OverviewEdit[] = [];
  const pending = new Map<PendingEdit, number | null>();
  const places = new Map<string, CachedPlace>();
  const threads = new Map<string, CachedThread>();
  const inflight = new Map<string, { refs: string; request: Promise<EmailMessage[]> }>();
  const warmRuns = new Map<string, Promise<void>>();
  let sources: Source[] = [];
  let listRun = 0;
  let threadRun = 0;
  let openKey: string | null = null;
  let cacheEpoch = 0;
  let warming = false;
  let warmed = false;
  let holds = 0;
  let heldRefresh = false;
  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let retained = 0;
  let stopEvents: (() => void) | null = null;
  let toastCount = 0;
  let noticeId = 0;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let syncStatus: readonly EmailSyncStatus[] = [];
  const syncShown = new Map<string, { id: string; text: string }>();
  const limitShown = new Map<string, { id: string; retryAt: string }>();

  const item = (key: string) => get().threads.find((entry) => entry.key === key);
  const folderName = (accountId: string, path: string) => folderLabel(get().overview, accountId, path) || path;

  function toast(content: MailboxToast, id = `email-${serverId}-${++toastCount}`): string {
    link.toaster?.show(id, content);
    return id;
  }

  function hideToast(id: string): void {
    link.toaster?.hide(id);
  }

  function failed(error: unknown): void {
    const { t, errorMessage } = currentText();
    toast({ variant: "danger", label: errorMessage(error, t("mobile.email.page.failed")) });
  }

  function refused(code: EmailErrorCode): void {
    const { t } = currentText();
    toast({ variant: "danger", label: t("mobile.email.page.failed"), description: t(EMAIL_ERROR_KEYS[code]) });
  }

  function showNotice(label: string, onUndo?: () => void) {
    const id = ++noticeId;
    const dismiss = () => {
      if (get().notice?.id !== id) return false;
      clearTimeout(noticeTimer);
      set({ notice: null });
      return true;
    };
    const undo = onUndo
      ? () => {
          if (dismiss()) onUndo();
        }
      : undefined;
    clearTimeout(noticeTimer);
    set({ notice: { id, label, undo } });
    noticeTimer = setTimeout(dismiss, NOTICE_MS);
    return dismiss;
  }

  function effectiveOverview(): EmailOverview | null {
    if (!rawOverview) return null;
    if (overviewEdits.length === 0) return rawOverview;
    const overview = cloneOverview(rawOverview);
    for (const edit of overviewEdits) edit.apply(overview);
    return overview;
  }

  function showOverview(): void {
    set({ overview: effectiveOverview() });
  }

  function editOverview(apply: (overview: EmailOverview) => void): OverviewEdit {
    const edit: OverviewEdit = { apply, settled: false };
    overviewEdits.push(edit);
    showOverview();
    return edit;
  }

  function settleOverview(edit: OverviewEdit, ok: boolean): void {
    if (ok) edit.settled = true;
    else {
      const index = overviewEdits.indexOf(edit);
      if (index !== -1) overviewEdits.splice(index, 1);
      showOverview();
    }
    link.refreshOverview();
  }

  function overlay(items: EmailListItem[], run: number): EmailListItem[] {
    const hidden = new Set<string>();
    const edited = new Map<string, EmailListItem>();
    for (const [entry, settledRun] of pending) {
      if (settledRun !== null && run > settledRun) {
        pending.delete(entry);
        continue;
      }
      if (entry.hide) hidden.add(entry.key);
      else {
        const found = edited.get(entry.key) ?? items.find((candidate) => candidate.key === entry.key);
        if (found) edited.set(entry.key, entry.edit(found));
      }
    }
    return items
      .filter((candidate) => !hidden.has(candidate.key))
      .map((candidate) => edited.get(candidate.key) ?? candidate);
  }

  function showThreads(items: EmailListItem[], run: number): EmailListItem[] {
    const { place, keptUnread, threads: current } = get();
    const shown = reconciled(
      current,
      overlay(newestFirst(items), run).filter((candidate) => placeMatches(place, candidate, keptUnread)),
    );
    set({ threads: shown, more: sources.some((source) => source.next !== null) });
    return shown;
  }

  function placeKey(): string | null {
    const { query, place } = get();
    if (query.trim() !== "") return null;
    return JSON.stringify(place);
  }

  function cachePlace(key: string | null, shown: readonly EmailListItem[]): void {
    if (key === null) return;
    remember(
      places,
      key,
      { threads: [...shown], sources: sources.map((source) => ({ ...source })), at: Date.now() },
      PLACE_CACHE_SIZE,
    );
  }

  function editCached(key: string, edit: (target: EmailListItem) => EmailListItem): void {
    for (const entry of places.values())
      entry.threads = entry.threads.map((target) => (target.key === key ? edit(target) : target));
  }

  function dropCached(keys: ReadonlySet<string>): void {
    for (const entry of places.values()) entry.threads = entry.threads.filter((target) => !keys.has(target.key));
    for (const key of keys) {
      threads.delete(key);
      inflight.delete(key);
    }
  }

  function forgetCache(): void {
    cacheEpoch += 1;
    warmed = false;
    places.clear();
    threads.clear();
    inflight.clear();
    threadRun += 1;
  }

  function hiddenKeys(): Set<string> {
    const hidden = new Set<string>();
    for (const entry of pending.keys()) if (entry.hide) hidden.add(entry.key);
    return hidden;
  }

  function currentSources(overview: EmailOverview, place: EmailPlace, known: readonly Source[]): Source[] {
    return placeSources(overview, place).map((folder) => ({
      accountId: folder.accountId,
      folderPath: folder.path,
      next:
        known.find((source) => source.accountId === folder.accountId && source.folderPath === folder.path)?.next ??
        null,
    }));
  }

  async function fetchWarmPlace(host: MobileEmailHost, overview: EmailOverview, place: EmailPlace, key: string) {
    const epoch = cacheEpoch;
    const targets = currentSources(overview, place, []);
    if (targets.length === 0) return;
    const pages = await Promise.all(targets.map((source) => host.list(listInput(source, "", null, place))));
    if (epoch !== cacheEpoch || places.has(key)) return;
    targets.forEach((source, index) => {
      source.next = pages[index]?.next ?? null;
    });
    const hidden = hiddenKeys();
    const items = newestFirst(pages.flatMap((page) => page.threads.map(toItem))).filter(
      (candidate) => !hidden.has(candidate.key) && placeMatches(place, candidate, null),
    );
    remember(places, key, { threads: items, sources: targets, at: Date.now() }, PLACE_CACHE_SIZE);
  }

  function warmPlace(host: MobileEmailHost, overview: EmailOverview, place: EmailPlace): Promise<void> {
    const key = JSON.stringify(place);
    if (places.has(key)) return Promise.resolve();
    const running = warmRuns.get(key);
    if (running) return running;
    const started = fetchWarmPlace(host, overview, place, key)
      .catch(() => undefined)
      .finally(() => warmRuns.delete(key));
    warmRuns.set(key, started);
    return started;
  }

  async function warmPlaces(): Promise<void> {
    const host = link.host;
    const overview = get().overview;
    if (warming || warmed || !host || overview === null) return;
    warming = true;
    const epoch = cacheEpoch;
    try {
      for (const kind of WARM_PLACES) {
        if (epoch !== cacheEpoch || retained === 0) return;
        if (get().loading && placeKey() === JSON.stringify({ kind })) continue;
        await warmPlace(host, overview, { kind });
      }
      warmed = true;
    } finally {
      warming = false;
    }
  }

  async function loadThreads(
    requested: LoadMode,
    { keepRows = false }: { keepRows?: boolean } = {},
  ): Promise<EmailRefreshResult> {
    let mode = requested;
    const host = link.host;
    const overview = get().overview;
    if (overview === null || !host) return "superseded";
    const run = ++listRun;
    const query = get().query.trim();
    const place = get().place;
    const cacheKey = placeKey();
    const warmRun = mode === "reset" && cacheKey !== null && !places.has(cacheKey) ? warmRuns.get(cacheKey) : undefined;
    if (warmRun) {
      set({ loading: true, failed: false, threads: [], more: false });
      await warmRun;
      if (run !== listRun) return "superseded";
    }
    const cached = mode === "reset" && cacheKey !== null ? recall(places, cacheKey) : undefined;
    if (cached) {
      sources = cached.sources.map((source) => ({ ...source }));
      set({ failed: false, loading: false, updatedAt: cached.at });
      showThreads([...cached.threads], run);
      if (Date.now() - cached.at < PLACE_FRESH_MS) return "updated";
      mode = "refresh";
    }
    if (mode !== "more") sources = currentSources(overview, place, mode === "reset" ? [] : sources);
    const targets = mode === "more" ? sources.filter((source) => source.next !== null) : sources;
    if (mode === "reset") set({ loading: true, failed: false, more: false, ...(keepRows ? {} : { threads: [] }) });
    else if (mode === "more") set({ loading: true, failed: false });
    try {
      const arrived: EmailListItem[] = [];
      const pages = await Promise.all(
        targets.map(async (source) => {
          const page = await host.list(listInput(source, query, mode === "more" ? source.next : null, place));
          if (mode === "reset" && targets.length > 1 && run === listRun) {
            source.next = page.next;
            arrived.push(...page.threads.map(toItem));
            showThreads(arrived, run);
          }
          return { source, page };
        }),
      );
      if (run !== listRun) return "superseded";
      const current = get().threads;
      let shown: EmailListItem[];
      if (mode === "more") {
        for (const { source, page } of pages) source.next = page.next;
        shown = showThreads([...current, ...pages.flatMap(({ page }) => page.threads.map(toItem))], run);
      } else if (mode === "reset") {
        for (const { source, page } of pages) source.next = page.next;
        shown = showThreads(
          pages.flatMap(({ page }) => page.threads.map(toItem)),
          run,
        );
      } else {
        const items = pages.flatMap(({ source, page }) => {
          const refreshed = refreshedSource(current, source, page);
          source.next = refreshed.next;
          return refreshed.items;
        });
        const keptItem = current.find((entry) => entry.key === get().keptUnread);
        if (keptItem && !items.some((entry) => entry.key === keptItem.key)) items.push(keptItem);
        shown = showThreads(items, run);
      }
      cachePlace(cacheKey, shown);
      set({ loading: false, failed: false, updatedAt: Date.now() });
      if (mode !== "more") void warmPlaces();
      return "updated";
    } catch (error) {
      if (run !== listRun) return "superseded";
      set({ loading: false, ...(mode === "reset" ? { failed: true } : {}) });
      if (mode !== "reset") failed(error);
      return "failed";
    }
  }

  function refresh(): void {
    void loadThreads("refresh").then(() => {
      if (openKey) void showThreadOf(openKey, true);
    });
  }

  function scheduleRefresh(): void {
    clearTimeout(changeTimer);
    if (holds > 0) {
      heldRefresh = true;
      return;
    }
    changeTimer = setTimeout(refresh, CHANGE_DELAY_MS);
  }

  async function holdRefresh<A>(run: () => Promise<A>): Promise<A> {
    holds += 1;
    try {
      return await run();
    } finally {
      holds -= 1;
      if (holds === 0 && heldRefresh) {
        heldRefresh = false;
        scheduleRefresh();
      }
    }
  }

  async function send(change: EmailChange): Promise<EmailApplyResult | null> {
    const host = link.host;
    if (!host) return null;
    try {
      const result = await host.apply(change);
      if (!result.ok) refused(result.error);
      return result;
    } catch (error) {
      failed(error);
      return null;
    }
  }

  async function changeOverview(
    change: EmailChange,
    apply: (overview: EmailOverview) => void,
  ): Promise<EmailApplyResult | null> {
    const edit = editOverview(apply);
    const result = await send(change);
    settleOverview(edit, result?.ok === true);
    return result;
  }

  async function changeSetting(change: EmailChange): Promise<EmailApplyResult | null> {
    const result = await send(change);
    if (result?.ok) link.refreshOverview();
    return result;
  }

  function editItem(
    key: string,
    edit: (target: EmailListItem) => EmailListItem,
    change: EmailChange,
    counts?: (overview: EmailOverview) => void,
  ): Promise<boolean> {
    const before = item(key);
    if (!before) return Promise.resolve(false);
    const entry: PendingEdit = { key, hide: false, edit };
    const countEdit = counts ? editOverview(counts) : null;
    pending.set(entry, null);
    set({ threads: get().threads.map((target) => (target.key === key ? edit(target) : target)) });
    editCached(key, edit);
    return send(change).then((result) => {
      if (countEdit) settleOverview(countEdit, result?.ok === true);
      if (result?.ok) {
        pending.set(entry, listRun);
        return true;
      }
      pending.delete(entry);
      const restore = (target: EmailListItem): EmailListItem => ({
        ...target,
        unread: before.unread,
        starred: before.starred,
        tagIds: [...before.tagIds],
      });
      editCached(key, restore);
      set({ threads: get().threads.map((target) => (target.key === key ? restore(target) : target)) });
      return false;
    });
  }

  function hideItems(keys: readonly string[]): { entries: PendingEdit[]; saved: EmailListItem[] } {
    const keySet = new Set(keys);
    const saved = get().threads.filter((candidate) => keySet.has(candidate.key));
    const entries = saved.map((candidate) => ({
      key: candidate.key,
      hide: true,
      edit: (target: EmailListItem) => target,
    }));
    for (const entry of entries) pending.set(entry, null);
    dropCached(keySet);
    set({ threads: get().threads.filter((candidate) => !keySet.has(candidate.key)) });
    return { entries, saved };
  }

  function reconcileChanges(): void {
    cacheEpoch += 1;
    places.clear();
    scheduleRefresh();
    link.refreshOverview();
  }

  async function moveGroups(
    groups: readonly MovedGroup[],
    to: string | null,
  ): Promise<MovedGroup[] | null | "incomplete"> {
    const moved: MovedGroup[] = [];
    let complete = true;
    for (const group of groups) {
      for (const refs of chunks(group.refs, EMAIL_LIMITS.refs)) {
        const change: EmailChange =
          to === null
            ? { kind: "archive", accountId: group.accountId, refs }
            : { kind: "move", accountId: group.accountId, refs, to };
        const result = await send(change);
        if (!result?.ok) return null;
        if (result.refs.length !== refs.length) complete = false;
        moved.push({ accountId: group.accountId, folderPath: group.folderPath, refs: result.refs });
      }
    }
    return complete ? moved : "incomplete";
  }

  async function moveBack(groups: readonly MovedGroup[]): Promise<void> {
    await holdRefresh(async () => {
      for (const group of groups) {
        const result = await send({ kind: "move", accountId: group.accountId, refs: group.refs, to: group.folderPath });
        if (!result?.ok) break;
      }
    });
    reconcileChanges();
  }

  function groupsOf(items: readonly EmailListItem[]): MovedGroup[] {
    const groups = new Map<string, MovedGroup>();
    for (const entry of items) {
      const id = `${entry.accountId}\u001f${entry.folderPath}`;
      const group = groups.get(id) ?? { accountId: entry.accountId, folderPath: entry.folderPath, refs: [] };
      group.refs.push(...entry.refs);
      groups.set(id, group);
    }
    return [...groups.values()];
  }

  function moveCounts(saved: readonly EmailListItem[], to: string | null) {
    return (overview: EmailOverview) => {
      for (const entry of saved) {
        const unread = entry.unread ? 1 : 0;
        const target = to ?? archivePath(overview, entry.accountId);
        countIn(overview, entry.accountId, entry.folderPath, -unread, -entry.count);
        if (target !== null) countIn(overview, entry.accountId, target, unread, entry.count);
      }
    };
  }

  function relocate(keys: readonly string[], to: string | null): Relocation {
    const { entries, saved } = hideItems(keys);
    if (saved.length === 0) return { saved, done: Promise.resolve([]) };
    const counts = editOverview(moveCounts(saved, to));
    const done = holdRefresh(() => moveGroups(groupsOf(saved), to)).then((moved) => {
      settleOverview(counts, moved !== null);
      for (const entry of entries) {
        if (moved === null) pending.delete(entry);
        else if (pending.has(entry)) pending.set(entry, listRun);
      }
      if (!Array.isArray(moved)) reconcileChanges();
      return moved;
    });
    return { saved, done };
  }

  function showRelocation(relocation: Relocation, message: string, undoRule?: () => void): void {
    const dismiss = showNotice(message);
    const notice = get().notice;
    void relocation.done.then((moved) => {
      if (moved === null) {
        dismiss();
        return;
      }
      if (moved === "incomplete" || get().notice !== notice || !notice) return;
      const undo = () => {
        if (!dismiss()) return;
        undoRule?.();
        if (moved.length > 0) void moveBack(moved);
      };
      clearTimeout(noticeTimer);
      set({ notice: { ...notice, undo } });
      noticeTimer = setTimeout(dismiss, NOTICE_MS);
    });
  }

  function relocateWithUndo(keys: readonly string[], to: string | null, message: string): void {
    const relocation = relocate(keys, to);
    if (relocation.saved.length > 0) showRelocation(relocation, message);
  }

  function setTag(key: string, tagId: string, on: boolean) {
    const target = item(key);
    if (!target || target.tagIds.includes(tagId) === on) return;
    const done = editItem(
      key,
      (entry) => {
        const has = entry.tagIds.includes(tagId);
        if (on && !has) return { ...entry, tagIds: [...entry.tagIds, tagId] };
        if (!on && has) return { ...entry, tagIds: entry.tagIds.filter((id) => id !== tagId) };
        return entry;
      },
      {
        kind: "tags",
        accountId: target.accountId,
        refs: [...target.refs],
        add: on ? [tagId] : [],
        remove: on ? [] : [tagId],
      },
    );
    const tag = get().overview?.tags.find((entry) => entry.id === tagId);
    if (on && tag) {
      const dismiss = showNotice(currentText().t("mobile.email.toast.tagged", { name: tag.name }), () => {
        void done.then(async (ok) => {
          if (!ok) return;
          const change: EmailChange = {
            kind: "tags",
            accountId: target.accountId,
            refs: [...target.refs],
            add: [],
            remove: [tagId],
          };
          const current = item(key);
          if (current && refsId(current.refs) === refsId(target.refs)) {
            await editItem(key, (entry) => ({ ...entry, tagIds: entry.tagIds.filter((id) => id !== tagId) }), change);
          } else await send(change);
          reconcileChanges();
        });
      });
      void done.then((ok) => {
        if (!ok) dismiss();
      });
    }
  }

  function setFlags(key: string, change: { seen?: boolean; flagged?: boolean }): void {
    const target = item(key);
    if (!target) return;
    const flags: EmailChange = {
      kind: "flags",
      accountId: target.accountId,
      refs: [...target.refs],
      ...(change.seen === undefined ? {} : { seen: change.seen }),
      ...(change.flagged === undefined ? {} : { flagged: change.flagged }),
    };
    const unreadDelta = change.seen === undefined || change.seen !== target.unread ? 0 : change.seen ? -1 : 1;
    void editItem(
      key,
      (entry) => ({
        ...entry,
        ...(change.seen === undefined ? {} : { unread: !change.seen }),
        ...(change.flagged === undefined ? {} : { starred: change.flagged }),
      }),
      flags,
      unreadDelta === 0
        ? undefined
        : (overview) => countIn(overview, target.accountId, target.folderPath, unreadDelta, 0),
    );
    if (change.seen === false && get().thread?.key === key) set({ keptUnread: key });
  }

  function markThreadRead(key: string): void {
    const target = item(key);
    if (!target?.unread) return;
    set({ keptUnread: key });
    void editItem(
      key,
      (entry) => ({ ...entry, unread: false }),
      { kind: "flags", accountId: target.accountId, refs: [...target.refs], seen: true },
      (overview) => countIn(overview, target.accountId, target.folderPath, -1, 0),
    );
  }

  function fetchThread(host: MobileEmailHost, target: EmailListItem) {
    const { key } = target;
    const id = refsId(target.refs);
    const running = inflight.get(key);
    if (running?.refs === id) return running.request;
    const refs = target.refs.map((ref) => ({ folderPath: ref.folderPath, uid: ref.uid }));
    const request = host
      .thread(link.drafts ? { accountId: target.accountId, refs, drafts: true } : { accountId: target.accountId, refs })
      .then(({ messages }) => {
        if (inflight.get(key)?.request === request) {
          remember(threads, key, { refs: id, at: Date.now(), messages }, THREAD_CACHE_SIZE);
        }
        return messages;
      })
      .finally(() => {
        if (inflight.get(key)?.request === request) inflight.delete(key);
      });
    inflight.set(key, { refs: id, request });
    return request;
  }

  function cachedThread(target: EmailListItem): CachedThread | undefined {
    const cached = threads.get(target.key);
    return cached && cached.refs === refsId(target.refs) ? cached : undefined;
  }

  function prefetchThread(target: EmailListItem) {
    const host = link.host;
    if (!host) return;
    const cached = cachedThread(target);
    if (cached && Date.now() - cached.at < THREAD_FRESH_MS) return;
    return fetchThread(host, target).catch(() => undefined);
  }

  function prefetchNeighbors(key: string): void {
    const list = get().threads;
    const index = list.findIndex((entry) => entry.key === key);
    if (index < 0) return;
    for (const neighbor of [list[index + 1], list[index - 1]]) {
      if (neighbor && !inflight.has(neighbor.key) && prefetchThread(neighbor)) return;
    }
  }

  async function showThreadOf(key: string, fresh: boolean): Promise<void> {
    const host = link.host;
    const target = item(key);
    if (!host || !target) {
      if (!target) set({ threadLoading: false, threadFailed: get().thread?.key !== key });
      return;
    }
    const run = ++threadRun;
    const cached = cachedThread(target);
    if (cached) {
      remember(threads, key, cached, THREAD_CACHE_SIZE);
      set({ thread: { key, messages: cached.messages }, threadLoading: false, threadFailed: false });
      if (!fresh && Date.now() - cached.at < THREAD_FRESH_MS) {
        prefetchNeighbors(key);
        return;
      }
    } else if (!fresh || get().thread?.key !== key) set({ thread: null, threadLoading: true, threadFailed: false });
    try {
      const messages = await fetchThread(host, target);
      if (run !== threadRun) return;
      set({ thread: { key, messages }, threadLoading: false, threadFailed: false });
      prefetchNeighbors(key);
    } catch (error) {
      if (run !== threadRun) return;
      set({ threadLoading: false, threadFailed: !cached });
      if (cached) failed(error);
    }
  }

  function inboxExceptionPath(accountId: string, lower: string): string | null {
    const overview = get().overview;
    if (!overview) return null;
    const covered = (overview.domainRules ?? []).some(
      (rule) => rule.accountId === accountId && emailDomainCovers(rule.domain, lower),
    );
    return covered ? (roleFolder(overview, accountId, "inbox")?.path ?? null) : null;
  }

  async function fileSender(accountId: string, address: string, folderPath: string | null): Promise<void> {
    const { t } = currentText();
    const overview = get().overview;
    const previous = ruleOf(overview, accountId, address)?.folderPath ?? null;
    const lower = address.toLowerCase();
    const savedPath = folderPath ?? inboxExceptionPath(accountId, lower);
    const name = senderName(
      get().threads.find((entry) => entry.from.address.toLowerCase() === lower)?.from ?? { name: "", address },
    );
    const keys =
      folderPath === null
        ? []
        : get()
            .threads.filter(
              (entry) =>
                entry.accountId === accountId &&
                entry.from.address.toLowerCase() === lower &&
                entry.folderPath !== folderPath,
            )
            .map((entry) => entry.key);
    const rule = await changeSetting({ kind: "rule-set", accountId, address, folderPath: savedPath });
    if (!rule?.ok) return;
    const undo = () => {
      void changeSetting({ kind: "rule-set", accountId, address, folderPath: previous });
    };
    if (folderPath === null) {
      showNotice(t("mobile.email.toast.senderInbox", { name }), undo);
      return;
    }
    const relocation = relocate(keys, folderPath);
    const count = relocation.saved.length;
    const label = t("mobile.email.toast.senderTo", { name, folder: folderName(accountId, folderPath) });
    const detail =
      count > 0 ? t("mobile.email.toast.senderMoved", { count }) : t("mobile.email.toast.senderNew", { address });
    showRelocation(relocation, [label, detail].join(" · "), undo);
  }

  function setPlace(place: EmailPlace): void {
    set({ place, query: "", keptUnread: null, sender: null });
    clearTimeout(searchTimer);
    void loadThreads("reset");
  }

  function leaveRemovedPlace(removed: (place: EmailPlace) => boolean): void {
    if (removed(get().place)) setPlace(INBOX_PLACE);
    else void loadThreads("refresh");
  }

  function syncText(status: EmailSyncStatus): string {
    const { format } = currentText();
    return `${format.number(status.loaded)}/${format.number(status.total)}`;
  }

  function showSync(): void {
    if (get().sync !== syncStatus) set({ sync: syncStatus });
    const { t, format } = currentText();
    const visible = retained > 0 && link.sync;
    const loading = new Set<string>();
    const listed = new Set<string>();
    for (const status of visible ? syncStatus : []) {
      const address = accountById(get().overview, status.accountId)?.address;
      if (address === undefined) continue;
      listed.add(status.accountId);
      if (status.total > 0) {
        loading.add(status.accountId);
        const text = syncText(status);
        const shown = syncShown.get(status.accountId);
        if (shown?.text !== text) {
          if (shown) hideToast(shown.id);
          const id = toast({
            label: t("mobile.email.toast.syncTitle", { address }),
            description: t("mobile.email.toast.syncProgress", {
              loaded: format.number(status.loaded),
              total: format.number(status.total),
            }),
            duration: "persistent",
          });
          syncShown.set(status.accountId, { id, text });
        }
      }
      const retryAt = status.retryAt;
      const wait = retryAt === null ? 0 : Date.parse(retryAt) - Date.now();
      const limit = limitShown.get(status.accountId);
      if (retryAt === null || !(wait > 0)) {
        if (limit) {
          hideToast(limit.id);
          limitShown.delete(status.accountId);
        }
      } else if (limit?.retryAt !== retryAt) {
        if (limit) hideToast(limit.id);
        const id = toast({
          variant: "warning",
          label: t("mobile.email.toast.limitedTitle", { address }),
          description: t("mobile.email.toast.limitedRetry", {
            time: format.date(new Date(retryAt), { hour: "numeric", minute: "2-digit" }),
          }),
          duration: wait,
        });
        limitShown.set(status.accountId, { id, retryAt });
      }
    }
    for (const [accountId, shown] of syncShown)
      if (!loading.has(accountId)) {
        hideToast(shown.id);
        syncShown.delete(accountId);
      }
    for (const [accountId, shown] of limitShown)
      if (!listed.has(accountId)) {
        hideToast(shown.id);
        limitShown.delete(accountId);
      }
  }

  function startEvents(): void {
    stopEvents = subscribeEmailEvents((eventServerId, event) => {
      if (eventServerId !== serverId) return;
      if (event.type === "sync") {
        syncStatus = event.accounts;
        showSync();
        return;
      }
      if (event.type === "templates") return;
      for (const entry of places.values()) entry.at = 0;
      if (event.type === "resync") {
        clearTimeout(changeTimer);
        forgetCache();
        refresh();
      } else scheduleRefresh();
    });
  }

  return {
    store,
    clear() {
      link.host = null;
      listRun += 1;
      openKey = null;
      rawOverview = null;
      sources = [];
      syncStatus = [];
      pending.clear();
      overviewEdits.length = 0;
      clearTimeout(noticeTimer);
      clearTimeout(changeTimer);
      clearTimeout(searchTimer);
      forgetCache();
      set({ ...INITIAL });
      showSync();
    },
    link(next) {
      const hadHost = link.host !== null;
      link = { ...link, ...next };
      if (!hadHost && link.host && get().overview && get().threads.length === 0 && !get().loading)
        void loadThreads("reset");
      showSync();
    },
    retain() {
      retained += 1;
      if (retained === 1) {
        startEvents();
        if (get().overview) refresh();
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        retained -= 1;
        if (retained > 0) return;
        stopEvents?.();
        stopEvents = null;
        clearTimeout(changeTimer);
        clearTimeout(searchTimer);
        showSync();
      };
    },
    receiveOverview(overview) {
      if (!overview || overview === rawOverview) return;
      const first = rawOverview === null;
      const accountsChanged = !first && accountsKey(rawOverview) !== accountsKey(overview);
      rawOverview = overview;
      if (accountsChanged) {
        forgetCache();
        set({ thread: null, threadLoading: false, threadFailed: false, threads: [], keptUnread: null, notice: null });
      }
      for (let index = overviewEdits.length - 1; index >= 0; index -= 1)
        if (overviewEdits[index]?.settled) overviewEdits.splice(index, 1);
      showOverview();
      if (overview.sync) syncStatus = overview.sync;
      showSync();
      const effective = get().overview;
      if (effective && !placeExists(effective, get().place)) {
        setPlace(INBOX_PLACE);
        return;
      }
      if (first || accountsChanged || (get().threads.length === 0 && get().failed)) {
        void loadThreads("reset").then(() => {
          if (accountsChanged && openKey) void showThreadOf(openKey, true);
        });
      }
    },
    setPlace,
    setQuery(query) {
      if (get().query === query) return;
      set({ query });
      clearTimeout(searchTimer);
      if (query.trim() === "") void loadThreads("reset", { keepRows: true });
      else searchTimer = setTimeout(() => void loadThreads("reset", { keepRows: true }), SEARCH_DELAY_MS);
    },
    setFilter(filter) {
      set({ filter });
    },
    setSender(address) {
      set({ sender: address === null ? null : address.toLowerCase() });
    },
    clearFilters() {
      const searched = get().query !== "";
      set({ filter: "all", sender: null, query: "" });
      if (searched) {
        clearTimeout(searchTimer);
        void loadThreads("reset");
      }
    },
    setEditing(editing) {
      set({ editing });
    },
    toggleCollapsed(id) {
      const collapsed = get().collapsed;
      set({ collapsed: collapsed.includes(id) ? collapsed.filter((entry) => entry !== id) : [...collapsed, id] });
    },
    loadMore() {
      if (get().loading || !get().more) return;
      void loadThreads("more");
    },
    refresh: () => loadThreads("refresh"),
    retry() {
      if (!rawOverview) {
        link.refreshOverview();
        return;
      }
      void loadThreads("reset");
    },
    cachedMessages: (target) => cachedThread(target)?.messages,
    prefetchThread,
    openThread(key) {
      const kept = get().keptUnread === key && get().thread?.key === key;
      if (get().keptUnread !== key) set({ keptUnread: null });
      openKey = key;
      void showThreadOf(key, false);
      if (!kept) markThreadRead(key);
      return () => {
        if (openKey !== key) return;
        openKey = null;
        threadRun += 1;
        set({ thread: null, threadLoading: false, threadFailed: false });
      };
    },
    reloadThread(key) {
      void showThreadOf(key, true);
    },
    item,
    knownSenders(accountId) {
      const byKey = new Map<string, EmailListItem>();
      for (const entry of [...get().threads, ...[...places.values()].flatMap((cached) => cached.threads)])
        if (entry.accountId === accountId && !byKey.has(entry.key)) byKey.set(entry.key, entry);
      return sendersOf([...byKey.values()]);
    },
    setFlags,
    setTag,
    move(key, folderPath) {
      const target = item(key);
      if (!target || target.folderPath === folderPath) return;
      relocateWithUndo(
        [key],
        folderPath,
        currentText().t("mobile.email.toast.moved", { folder: folderName(target.accountId, folderPath) }),
      );
    },
    archive(key) {
      const target = item(key);
      if (!target || get().place.kind === "archive") return;
      const { t } = currentText();
      relocateWithUndo(
        [key],
        null,
        t("mobile.email.toast.archived", { subject: target.subject || t("mobile.emailCompose.envelopeNoSubject") }),
      );
    },
    fileSender(accountId, address, folderPath) {
      void fileSender(accountId, address, folderPath);
    },
    async createFolder(accountId, parentPath, name) {
      const result = await changeSetting({ kind: "folder-create", accountId, parentPath, name });
      return result?.ok ? result.id : null;
    },
    async renameFolder(accountId, path, name) {
      const result = await changeOverview({ kind: "folder-rename", accountId, path, name }, (overview) =>
        editFolder(overview, accountId, path, (folder) => {
          folder.name = name;
        }),
      );
      if (!result?.ok) return null;
      const place = get().place;
      if (place.kind === "folder" && place.accountId === accountId && place.path === path && result.id !== null)
        setPlace({ kind: "folder", accountId, path: result.id });
      return result.id ?? path;
    },
    deleteFolder(accountId, path) {
      const name = folderName(accountId, path);
      void changeOverview({ kind: "folder-delete", accountId, path }, (overview) =>
        withoutFolder(overview, accountId, path),
      ).then((result) => {
        if (result?.ok) showNotice(currentText().t("mobile.email.toast.deleted", { name }));
      });
      const overview = get().overview;
      leaveRemovedPlace((place) => place.kind === "folder" && overview !== null && !placeExists(overview, place));
    },
    setFolderIcon(accountId, path, icon) {
      void changeOverview({ kind: "folder-icon", accountId, path, icon }, (overview) =>
        editFolder(overview, accountId, path, (folder) => {
          folder.icon = icon;
        }),
      );
    },
    markFolderRead(accountId, path) {
      const inFolder = (entry: { accountId: string; folderPath: string }) =>
        entry.accountId === accountId && entry.folderPath === path;
      const changed = new Set<EmailListItem>();
      const markRead = (entry: EmailListItem) => {
        if (!entry.unread || !inFolder(entry)) return entry;
        const read = { ...entry, unread: false };
        changed.add(read);
        return read;
      };
      for (const entry of places.values()) entry.threads = entry.threads.map(markRead);
      set({ threads: get().threads.map(markRead) });
      void changeOverview({ kind: "folder-read", accountId, path }, (overview) =>
        editFolder(overview, accountId, path, (folder) => {
          folder.unread = 0;
        }),
      ).then((result) => {
        if (result?.ok) return;
        set({ threads: get().threads.map((entry) => (changed.has(entry) ? { ...entry, unread: true } : entry)) });
        reconcileChanges();
      });
    },
    async createTag(name, hue) {
      const result = await changeSetting({ kind: "tag-create", name, hue });
      return result?.ok ? result.id : null;
    },
    async updateTag(tagId, change) {
      const result = await changeOverview(
        {
          kind: "tag-update",
          tagId,
          ...(change.name === undefined ? {} : { name: change.name }),
          ...(change.hue === undefined ? {} : { hue: change.hue }),
        },
        (overview) =>
          editTag(overview, tagId, (tag) => {
            if (change.name !== undefined) tag.name = change.name;
            if (change.hue !== undefined) tag.hue = change.hue;
          }),
      );
      return result?.ok ? tagId : null;
    },
    deleteTag(tagId) {
      const name = get().overview?.tags.find((tag) => tag.id === tagId)?.name ?? "";
      void changeOverview({ kind: "tag-delete", tagId }, (overview) => {
        overview.tags = overview.tags.filter((tag) => tag.id !== tagId);
      }).then((result) => {
        if (result?.ok) showNotice(currentText().t("mobile.email.toast.deleted", { name }));
      });
      leaveRemovedPlace((place) => place.kind === "tag" && place.tagId === tagId);
    },
    reorderTags(tagIds) {
      void changeOverview({ kind: "tag-order", tagIds }, (overview) => {
        overview.order = { tags: [...tagIds], folders: overview.order?.folders ?? [] };
      });
    },
    reorderFolders(accountId, paths) {
      void changeOverview({ kind: "folder-order", accountId, paths }, (overview) => {
        const others = (overview.order?.folders ?? []).filter((place) => place.accountId !== accountId);
        overview.order = {
          tags: overview.order?.tags ?? [],
          folders: [...others, ...paths.map((path) => ({ accountId, path }))],
        };
      });
    },
    failed,
  };
}

const mailboxes = new Map<string, EmailMailbox>();

function mailboxKey(scope: string, serverId: string): string {
  return `${scope}\u001f${serverId}`;
}

export function clearEmailMailbox(scope: string, serverId: string): void {
  mailboxes.get(mailboxKey(scope, serverId))?.clear();
}

export function emailMailbox(scope: string, serverId: string): EmailMailbox {
  const key = mailboxKey(scope, serverId);
  const found = recall(mailboxes, key);
  if (found) return found;
  const created = createMailbox(serverId);
  remember(mailboxes, key, created, MAILBOX_MEMORY);
  return created;
}

export function visibleThreads(state: MailboxState): EmailListItem[] {
  const { threads, filter, sender, keptUnread } = state;
  return threads.filter(
    (entry) =>
      filterMatches(filter, entry, keptUnread) && (sender === null || entry.from.address.toLowerCase() === sender),
  );
}
