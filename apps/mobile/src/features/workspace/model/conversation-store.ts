import {
  type AgentEvent,
  type ConversationMessage,
  type ConversationPage,
  keepsEarlierMessages,
  openExchangesOutside,
} from "@openbot/contracts/ipc";

import { replaceEqualDeep } from "@tanstack/react-query";
import type { PushNotificationPreview } from "../../push-notifications/push-notification-inbox-model";
import { perfMarks } from "../../screen-metrics/perf-marks";

type Delta = Extract<AgentEvent, { type: "conversation-delta" }>;
export interface MobileConversation extends ConversationPage {
  olderLoading: boolean;
  olderError: boolean;
  detached: boolean;
}
export type PushConversationPreview = Omit<PushNotificationPreview, "serverId">;
export type MobileConversationMessage = ConversationMessage & { shortened?: true };

interface PendingReplies {
  byId: Map<string, PushConversationPreview>;
  display: MobileConversation | undefined;
}

function matchesThread(reply: PushConversationPreview, thread: string | null) {
  return thread === null || reply.threadId === null || reply.threadId === thread;
}

function withReplies(
  agentId: string,
  current: MobileConversation | undefined,
  pending: PendingReplies,
  known: ReadonlyMap<string, number> | undefined,
): MobileConversation | undefined {
  if (current?.detached) return undefined;
  const replies = Array.from(pending.byId.values());
  const threadId = current ? current.threadId : (replies.at(-1)?.threadId ?? null);
  const messages: MobileConversationMessage[] = [];
  for (const reply of replies) {
    if (known?.has(reply.messageId) || !matchesThread(reply, threadId)) continue;
    const { messageId: id, text, createdAt, truncated } = reply;
    const state = truncated ? ({ status: "streaming", shortened: true } as const) : ({ status: "completed" } as const);
    messages.push({ id, text, createdAt, ...state, author: "assistant", source: "assistant" });
  }
  if (!messages.length) return undefined;
  if (current) return { ...current, messages: current.messages.concat(messages) };
  return {
    agentId,
    revision: 0,
    threadId,
    messages,
    activeTurnId: null,
    references: {},
    pageInfo: { olderCursor: null, hasOlder: false },
    detached: false,
    olderError: false,
    olderLoading: false,
  };
}

type ReadPage = (cursor?: string) => Promise<ConversationPage>;
type ReadLivePage = () => Promise<ConversationPage | null>;
interface LatestRead {
  promise: Promise<ConversationPage>;
  dirty: boolean;
  stale: boolean;
  attach: boolean;
  baseRevision: number;
  deltas: Delta[];
}

const KEPT_MESSAGES = 50;

export class MobileConversationStore {
  #entries = new Map<string, MobileConversation>();
  #pendingReplies = new Map<string, PendingReplies>();
  #listeners = new Map<string, Set<() => void>>();
  #indices = new Map<string, Map<string, number>>();
  #deltas = new Map<string, Delta[]>();
  #cancelFrame: (() => void) | null = null;
  #olderLoads = new Map<string, symbol>();
  #loads = new Map<string, LatestRead>();
  #latestPages = new Map<string, { firstId: string; pageInfo: ConversationPage["pageInfo"] }>();
  #upToDate = new Set<string>();
  #missedLatest = new Set<string>();
  #latestReads = new Map<string, number>();
  #latestLoads = 0;
  #cached = new Set<string>();
  readonly #prefetched = new Set<string>();
  #beforeDetach = new Map<string, ConversationPage>();

  constructor(private schedule: (flush: () => void) => () => void) {}

  get(agentId: string) {
    return this.#pendingReplies.get(agentId)?.display ?? this.#entries.get(agentId);
  }

  has(agentId: string) {
    return this.#entries.has(agentId);
  }

  hasObserved() {
    return this.#listeners.size > 0;
  }

  isObserved(agentId: string) {
    return Boolean(this.#listeners.get(agentId)?.size);
  }

  isUpToDate(agentId: string) {
    if (!this.#upToDate.has(agentId)) return false;
    const loaded = this.#entries.get(agentId);
    return Boolean(loaded && !loaded.detached);
  }

  holdsRevision(agentId: string, revision: number, threadId?: string | null) {
    const entry = this.#entries.get(agentId);
    if (!entry) return false;
    if (threadId !== undefined && threadId !== entry.threadId) return false;
    return entry.revision >= revision || this.#queuedRevision(agentId, entry.threadId) >= revision;
  }

  #queuedRevision(agentId: string, threadId: string | null) {
    let revision = 0;
    for (const delta of this.#deltas.get(agentId) ?? []) {
      if ((threadId === null || delta.threadId === threadId) && delta.revision > revision) revision = delta.revision;
    }
    return revision;
  }

  missedLatest(agentId: string) {
    return this.#missedLatest.has(agentId);
  }

  #markMissedLatest(agentId: string, load: number) {
    if ((this.#latestReads.get(agentId) ?? 0) > load) return;
    this.#upToDate.delete(agentId);
    this.#missedLatest.add(agentId);
  }

  markStale() {
    this.#upToDate.clear();
  }

  invalidate(agentId: string) {
    if (this.isObserved(agentId)) return true;
    this.#upToDate.delete(agentId);
    const pending = this.#loads.get(agentId);
    if (pending) pending.stale = true;
    return false;
  }

  acceptsLiveChange(agentId: string) {
    return Boolean(this.get(agentId) || this.isObserved(agentId)) && this.invalidate(agentId);
  }

  subscribe(agentId: string, listener: () => void) {
    this.#prefetched.delete(agentId);
    let listeners = this.#listeners.get(agentId);
    if (!listeners) {
      listeners = new Set();
      this.#listeners.set(agentId, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        this.#listeners.delete(agentId);
        const entry = this.#entries.get(agentId);
        if (entry?.detached) {
          const latest = this.#beforeDetach.get(agentId);
          this.remove(agentId);
          if (latest) this.restore(latest);
          return;
        }
        if (entry) this.#publish(agentId, entry);
      }
    };
  }

  applyPushPreview(preview: PushConversationPreview) {
    const { agentId, messageId } = preview;
    const page = this.#entries.get(agentId);
    if (page && (page.detached || this.isUpToDate(agentId) || !matchesThread(preview, page.threadId))) return;
    if (this.#indices.get(agentId)?.has(messageId)) return;
    let pending = this.#pendingReplies.get(agentId);
    if (!pending) {
      pending = { byId: new Map(), display: undefined };
      this.#pendingReplies.set(agentId, pending);
    }
    const { byId } = pending;
    if (byId.has(messageId)) return;
    byId.set(messageId, preview);
    if (byId.size > 10) {
      const oldest = byId.keys().next();
      if (!oldest.done) byId.delete(oldest.value);
    }
    this.#notify(agentId);
  }

  remove(agentId: string) {
    this.#entries.delete(agentId);
    this.#pendingReplies.delete(agentId);
    this.#latestPages.delete(agentId);
    this.#upToDate.delete(agentId);
    this.#missedLatest.delete(agentId);
    this.#latestReads.delete(agentId);
    this.#cached.delete(agentId);
    this.#prefetched.delete(agentId);
    this.#indices.delete(agentId);
    this.#deltas.delete(agentId);
    this.#loads.delete(agentId);
    this.#olderLoads.delete(agentId);
    this.#beforeDetach.delete(agentId);
    for (const listener of this.#listeners.get(agentId) ?? []) listener();
  }

  removeMessage(agentId: string, messageId: string) {
    this.flush();
    const saved = this.#beforeDetach.get(agentId);
    if (saved) {
      const { [messageId]: _deleted, ...references } = saved.references;
      this.#beforeDetach.set(agentId, {
        ...saved,
        messages: saved.messages.filter((message) => message.id !== messageId),
        references,
      });
    }
    const removed = this.#pendingReplies.get(agentId)?.byId.delete(messageId);
    const current = this.#entries.get(agentId);
    if (!current || (!this.#indices.get(agentId)?.has(messageId) && !(messageId in current.references))) {
      if (removed) this.#notify(agentId);
      return;
    }
    const messages = current.messages.filter(({ id }) => id !== messageId);
    const { [messageId]: _removed, ...references } = current.references;
    this.#publish(agentId, { ...current, messages, references });
  }

  cancelRequests() {
    this.markStale();
    for (const agentId of this.#loads.keys()) this.#missedLatest.add(agentId);
    this.#loads.clear();
    this.#olderLoads.clear();
    for (const [id, entry] of this.#entries) {
      if (entry.olderLoading) this.#publish(id, { ...entry, olderLoading: false }, false);
    }
  }

  dispose() {
    this.#cancelFrame?.();
    this.#cancelFrame = null;
    this.#deltas.clear();
    this.cancelRequests();
  }

  #notify(agentId: string) {
    const pending = this.#pendingReplies.get(agentId);
    if (pending) {
      if (pending.byId.size === 0) this.#pendingReplies.delete(agentId);
      else pending.display = withReplies(agentId, this.#entries.get(agentId), pending, this.#indices.get(agentId));
    }
    for (const listener of this.#listeners.get(agentId) ?? []) listener();
  }

  #publish(agentId: string, next: MobileConversation, reindex = true) {
    const entry = this.isObserved(agentId) ? next : this.#trim(agentId, next);
    if (!entry) {
      this.remove(agentId);
      return;
    }
    if (this.#entries.get(agentId) === entry && !this.#pendingReplies.get(agentId)?.display) return;
    this.#entries.set(agentId, entry);
    if (reindex || entry !== next)
      this.#indices.set(agentId, new Map(entry.messages.map((message, index) => [message.id, index])));
    this.#notify(agentId);
  }

  #trim(agentId: string, entry: MobileConversation): MobileConversation | undefined {
    if (entry.messages.length <= KEPT_MESSAGES) return entry;
    const latest = this.#latestPages.get(agentId);
    const first = latest ? entry.messages.findIndex((message) => message.id === latest.firstId) : -1;
    if (!latest || first < 0) return undefined;
    if (first === 0) return entry;
    return {
      ...entry,
      messages: entry.messages.slice(first),
      pageInfo: latest.pageInfo,
      olderLoading: false,
      olderError: false,
    };
  }

  markWarmed(agentId: string) {
    if (this.has(agentId) && !this.isObserved(agentId)) this.#prefetched.add(agentId);
  }

  warmedAgentIds(): ReadonlySet<string> {
    return this.#prefetched;
  }

  restore(page: ConversationPage, warmed = false) {
    const { agentId } = page;
    if (this.has(agentId)) return;
    this.#applyPage(page, { restoring: true });
    this.#cached.add(agentId);
    if (warmed) this.markWarmed(agentId);
  }

  cachedPage(agentId: string): ConversationPage | undefined {
    const current = this.#entries.get(agentId);
    if (current?.detached) return this.#beforeDetach.get(agentId);
    const entry = current ? this.#trim(agentId, current) : undefined;
    if (!entry) return undefined;
    const { olderLoading: _loading, olderError: _error, detached: _detached, ...page } = entry;
    return page;
  }

  applyPage(page: ConversationPage, cursor?: string, attach = false) {
    this.#applyPage(page, { cursor, attach });
  }

  #applyPage(page: ConversationPage, options: { cursor?: string | undefined; attach?: boolean; restoring?: boolean }) {
    const { cursor, attach, restoring } = options;
    if (cursor) this.flush();
    const current = this.#entries.get(page.agentId);
    if (cursor && (!current || current.threadId !== page.threadId || current.pageInfo.olderCursor !== cursor)) return;
    const read = cursor ? undefined : this.#loads.get(page.agentId);
    const saved = current?.detached ? this.#beforeDetach.get(page.agentId) : undefined;
    const heldRevision = Math.max(read?.baseRevision ?? current?.revision ?? 0, saved?.revision ?? 0);
    if (!cursor && current && page.revision < heldRevision && !this.#cached.has(page.agentId)) return;
    if (!cursor && !restoring) {
      this.#cached.delete(page.agentId);
      const pending = this.#pendingReplies.get(page.agentId);
      if (pending?.display) pending.byId.clear();
      else this.#pendingReplies.delete(page.agentId);
    }
    const sameThread = current?.threadId === page.threadId;
    const indices = sameThread ? this.#indices.get(page.agentId) : undefined;
    const overlap = page.messages.find((message) => indices?.has(message.id));
    const keepDetached = current?.detached && sameThread && !attach && !overlap;
    if (!cursor && keepDetached && page.pageInfo.hasOlder) {
      this.#beforeDetach.set(page.agentId, replaceEqualDeep(saved, page));
      return;
    }
    if (!cursor) this.#beforeDetach.delete(page.agentId);
    const oldMessages = sameThread && current ? current.messages : [];
    const retain =
      sameThread &&
      (Boolean(cursor) || keepsEarlierMessages(oldMessages, current?.pageInfo, page.messages[0], page.pageInfo));
    const oldById = new Map(oldMessages.map((message) => [message.id, message]));
    const fetched = page.messages.map((message) => {
      const old = oldById.get(message.id);
      if (!old) return message;
      if (cursor) return old;
      return replaceEqualDeep(old, message);
    });
    const fetchedById = new Map(fetched.map((message) => [message.id, message]));
    const fetchedIds = new Set(fetchedById.keys());
    const first = retain && overlap ? (indices?.get(overlap.id) ?? 0) : 0;
    let messages: ConversationMessage[];
    if (cursor)
      messages = [
        ...fetched.filter((message) => !oldById.has(message.id)),
        ...oldMessages.map((message) =>
          fetchedIds.has(message.id) ? (fetchedById.get(message.id) ?? message) : message,
        ),
      ];
    else {
      messages = [...oldMessages.slice(0, first).filter((message) => !fetchedIds.has(message.id)), ...fetched];
    }
    const next = replaceEqualDeep(current, {
      ...page,
      ...(cursor && current ? { revision: current.revision, activeTurnId: current.activeTurnId } : {}),
      messages,
      references: { ...(retain ? current?.references : {}), ...page.references },
      pageInfo: !cursor && retain && current && first > 0 ? current.pageInfo : page.pageInfo,
      olderLoading: current?.olderLoading ?? false,
      olderError: false,
      detached: cursor ? (current?.detached ?? false) : false,
    });
    const firstId = page.messages[0]?.id;
    if (!cursor && firstId) this.#latestPages.set(page.agentId, { firstId, pageInfo: page.pageInfo });
    if (!read) {
      this.#publish(page.agentId, next);
      return;
    }
    read.baseRevision = page.revision;
    read.deltas = read.deltas.filter((delta) => delta.revision > read.baseRevision);
    const replayed = streamDeltas(next, indexOf(next.messages), read.deltas);
    this.#publish(page.agentId, replayed?.entry ?? next);
  }

  unsettledRowsBeforeLatest(agentId: string): string[] {
    const current = this.#entries.get(agentId);
    const firstId = this.#latestPages.get(agentId)?.firstId;
    const first = current && firstId ? current.messages.findIndex((message) => message.id === firstId) : -1;
    if (!current || first <= 0) return [];
    const before = current.messages.slice(0, first);
    const endedStreaming = before.flatMap((message) =>
      message.status === "streaming" && message.turnId !== current.activeTurnId ? [message.id] : [],
    );
    return [...new Set([...openExchangesOutside(before, []), ...endedStreaming])];
  }

  replaceMessage(page: ConversationPage, messageId: string) {
    this.flush();
    const current = this.#entries.get(page.agentId);
    const message = page.messages.find((candidate) => candidate.id === messageId);
    if (!current || !message || current.threadId !== page.threadId || page.revision < current.revision) return;
    const index = current.messages.findIndex((candidate) => candidate.id === messageId);
    if (index < 0) return;
    const messages = [...current.messages];
    messages[index] = replaceEqualDeep(current.messages[index], message);
    if (messages[index] !== current.messages[index]) this.#publish(page.agentId, { ...current, messages });
  }

  applyAround(page: ConversationPage) {
    if (!this.isObserved(page.agentId)) return;
    this.flush();
    const current = this.#entries.get(page.agentId);
    const indices =
      current && !current.detached && current.threadId === page.threadId ? this.#indices.get(page.agentId) : undefined;
    const overlap = indices ? page.messages.findIndex((message) => indices.has(message.id)) : -1;
    if (current && overlap >= 0) {
      if (overlap === 0) return;
      this.#publish(page.agentId, {
        ...current,
        messages: [...page.messages.slice(0, overlap), ...current.messages],
        references: { ...current.references, ...page.references },
        pageInfo: page.pageInfo,
        olderError: false,
      });
      return;
    }
    const latest = current && !current.detached ? this.cachedPage(page.agentId) : undefined;
    if (latest) this.#beforeDetach.set(page.agentId, latest);
    this.#latestPages.delete(page.agentId);
    this.#upToDate.delete(page.agentId);
    this.#publish(page.agentId, { ...page, olderLoading: false, olderError: false, detached: true });
  }

  loadLatest(
    agentId: string,
    read: ReadPage,
    isCurrent: () => boolean,
    refresh = false,
    attach = false,
    readLive?: ReadLivePage,
  ): Promise<ConversationPage> {
    const pending = this.#loads.get(agentId);
    if (pending) {
      if (refresh) pending.dirty = true;
      if (attach) pending.attach = true;
      return pending.promise;
    }
    const serial = ++this.#latestLoads;
    const load: LatestRead = {
      baseRevision: this.#entries.get(agentId)?.revision ?? 0,
      deltas: [],
      dirty: false,
      stale: false,
      attach,
      promise: Promise.resolve()
        .then(async () => {
          let page: ConversationPage;
          let readNext = read;
          do {
            load.dirty = false;
            load.stale = false;
            page = await readNext().catch(async (error: unknown) => {
              load.dirty = false;
              const live = isCurrent() && this.#loads.get(agentId) === load ? await readLive?.() : null;
              if (!live) throw error;
              readNext = async () => (await readLive?.()) ?? read();
              return live;
            });
            if (page.agentId !== agentId) throw new Error("The server returned a page for another conversation.");
            if (!isCurrent() || this.#loads.get(agentId) !== load) {
              this.#markMissedLatest(agentId, serial);
              return page;
            }
            this.applyPage(page, undefined, load.attach);
          } while (load.dirty || (load.stale && this.isObserved(agentId)));
          if (load.stale) return page;
          this.#upToDate.add(agentId);
          this.#missedLatest.delete(agentId);
          this.#latestReads.set(agentId, serial);
          perfMarks.fresh("agent", agentId);
          return page;
        })
        .catch((error: unknown) => {
          this.#markMissedLatest(agentId, serial);
          throw error;
        })
        .finally(() => {
          if (this.#loads.get(agentId) === load) {
            this.#loads.delete(agentId);
            if (this.#deltas.has(agentId)) this.flush();
          }
        }),
    };
    this.#loads.set(agentId, load);
    return load.promise;
  }

  async loadOlder(agentId: string, read: ReadPage, isCurrent: () => boolean) {
    const current = this.#entries.get(agentId);
    const cursor = current?.pageInfo.olderCursor;
    if (!current || current.olderLoading || !current.pageInfo.hasOlder || !cursor) return;
    const token = Symbol();
    this.#olderLoads.set(agentId, token);
    const valid = () => isCurrent() && this.#olderLoads.get(agentId) === token;
    this.#publish(agentId, { ...current, olderLoading: true, olderError: false }, false);
    try {
      const page = await read(cursor);
      if (page.agentId !== agentId) throw new Error("The server returned a page for another conversation.");
      if (valid()) this.applyPage(page, cursor);
    } catch {
      const latest = this.#entries.get(agentId);
      if (valid() && latest?.pageInfo.olderCursor === cursor)
        this.#publish(agentId, { ...latest, olderError: true }, false);
    } finally {
      const latest = this.#entries.get(agentId);
      if (this.#olderLoads.get(agentId) === token) {
        this.#olderLoads.delete(agentId);
        if (latest) this.#publish(agentId, { ...latest, olderLoading: false }, false);
      }
    }
  }

  enqueue(delta: Delta) {
    const { agentId } = delta;
    if (!this.#entries.has(agentId)) {
      this.#loads.get(agentId)?.deltas.push(delta);
      return;
    }
    if (!this.#loads.has(agentId) && !this.#upToDate.has(agentId) && !this.isObserved(agentId)) return;
    const batch = this.#deltas.get(agentId);
    if (batch) batch.push(delta);
    else this.#deltas.set(agentId, [delta]);
    this.#cancelFrame ??= this.schedule(() => this.flush());
  }

  flush() {
    this.#cancelFrame?.();
    this.#cancelFrame = null;
    const pending = this.#deltas;
    this.#deltas = new Map();
    for (const [agentId, deltas] of pending) {
      this.#loads.get(agentId)?.deltas.push(...deltas);
      const current = this.#entries.get(agentId);
      const indices = this.#indices.get(agentId);
      if (!current || !indices) continue;
      const streamed = streamDeltas(current, indices, deltas);
      if (!streamed) continue;
      const pendingReplies = this.#pendingReplies.get(agentId);
      if (pendingReplies) {
        for (const { id } of streamed.entry.messages) pendingReplies.byId.delete(id);
      }
      this.#publish(agentId, streamed.entry, streamed.added);
    }
  }
}

function indexOf(messages: ConversationMessage[]) {
  return new Map(messages.map((message, index) => [message.id, index]));
}

function streamDeltas(current: MobileConversation, indices: Map<string, number>, deltas: Delta[]) {
  let revision = current.revision;
  let threadId = current.threadId;
  let activeTurnId = current.activeTurnId;
  const updates = new Map<string, { event: Delta; parts: string[] }>();
  for (const event of deltas) {
    if (event.revision <= revision || (threadId !== null && event.threadId !== threadId)) continue;
    threadId = event.threadId;
    const update = updates.get(event.messageId);
    if (update) {
      update.parts.push(event.delta);
      if (event.itemType !== undefined && update.event.itemType === undefined) {
        update.event = { ...update.event, itemType: event.itemType };
      }
    } else updates.set(event.messageId, { event, parts: [event.delta] });
    revision = event.revision;
    activeTurnId = event.turnId;
  }
  if (!updates.size) return undefined;
  const messages = [...current.messages];
  let added = false;
  for (const [messageId, { event, parts }] of updates) {
    const text = parts.join("");
    const index = indices.get(messageId);
    if (index === undefined) {
      if (current.detached) continue;
      added = true;
      messages.push({
        id: messageId,
        turnId: event.turnId,
        author: "assistant",
        source: "assistant",
        text,
        createdAt: event.createdAt,
        status: "streaming",
        ...(event.itemType === undefined ? {} : { itemType: event.itemType }),
      });
    } else {
      const message = messages[index];
      if (!message) throw new Error("The streamed message is missing.");
      messages[index] = {
        ...message,
        text: message.text + text,
        status: "streaming",
        ...(event.itemType !== undefined && message.itemType === undefined ? { itemType: event.itemType } : {}),
      };
    }
  }
  return { entry: { ...current, messages, revision, activeTurnId, threadId }, added };
}
