import type { EmailThreadSummary } from "@openbot/contracts/ipc";
import { createEffect, createMemo, createSignal, onSettled, untrack } from "solid-js";
import type { EmailHost } from "./email-port";
import { EMAIL_SEEN_STORAGE_KEY, readSeenInboxes, type SeenInboxes, saveSeenInboxes } from "./email-seen-storage";

type EmailNoticeHost = Pick<EmailHost, "overview" | "list" | "onChanged">;

interface InboxMail {
  accountId: string;
  newest: number;
  newestUnread: number;
}

interface ServerInboxes {
  serverId: string;
  inboxes: readonly InboxMail[];
}

function newestUid(threads: readonly EmailThreadSummary[], folderPath: string): number {
  const refs = threads.flatMap((thread) => thread.refs).filter((ref) => ref.folderPath === folderPath);
  return refs.reduce((newest, ref) => Math.max(newest, ref.uid), 0);
}

async function readInboxes(host: EmailNoticeHost): Promise<InboxMail[]> {
  const overview = await host.overview();
  const inboxes = overview.folders.filter((folder) => folder.role === "inbox" && folder.selectable);
  const read = inboxes.map(async ({ accountId, path }): Promise<InboxMail[]> => {
    try {
      const { threads } = await host.list({ accountId, folderPath: path });
      const unread = threads.filter((thread) => thread.unread);
      return [{ accountId, newest: newestUid(threads, path), newestUnread: newestUid(unread, path) }];
    } catch {
      return [];
    }
  });
  return (await Promise.all(read)).flat();
}

function seenAfter(seen: SeenInboxes, inboxes: readonly InboxMail[], pageOpen: boolean): SeenInboxes {
  const next = { ...seen };
  for (const { accountId, newest } of inboxes) if (pageOpen || next[accountId] === undefined) next[accountId] = newest;
  return next;
}

function hasNewMail(seen: SeenInboxes, inboxes: readonly InboxMail[]): boolean {
  return inboxes.some(({ accountId, newestUnread }) => newestUnread > (seen[accountId] ?? newestUnread));
}

export function createEmailNotice(options: {
  serverId: () => string | undefined;
  host: (serverId: string) => EmailNoticeHost;
  pageOpen: () => boolean;
}): () => boolean {
  const [mail, setMail] = createSignal<ServerInboxes | null>(null);
  const [notice, setNotice] = createSignal(false);

  const pageOpen = createMemo(options.pageOpen);

  createEffect(createMemo(options.serverId), (serverId) => {
    setMail(null);
    if (serverId === undefined) return;
    const host = options.host(serverId);
    let stopped = false;
    let reading = false;
    let changedWhileReading = false;
    const read = async () => {
      changedWhileReading = reading;
      if (reading) return;
      reading = true;
      const inboxes = await readInboxes(host).catch(() => null);
      reading = false;
      if (stopped) return;
      if (inboxes) setMail({ serverId, inboxes });
      if (changedWhileReading) void read();
    };
    void read();
    const stop = host.onChanged((cause) => {
      if (cause !== "templates") void read();
    });
    return () => {
      stopped = true;
      stop();
    };
  });

  const markSeen = ({ serverId, inboxes }: ServerInboxes, open: boolean) => {
    const seen = readSeenInboxes(serverId);
    const next = seenAfter(seen, inboxes, open);
    if (inboxes.some(({ accountId }) => next[accountId] !== seen[accountId])) saveSeenInboxes(serverId, next);
  };
  const showNotice = (current: ServerInboxes | null, open: boolean) => {
    setNotice(current !== null && !open && hasNewMail(readSeenInboxes(current.serverId), current.inboxes));
  };

  createEffect(
    () => ({ mail: mail(), open: pageOpen() }),
    (current) => {
      if (current.mail) markSeen(current.mail, current.open);
      showNotice(current.mail, current.open);
    },
  );

  onSettled(() => {
    const seenInOtherWindow = (event: StorageEvent) => {
      if (event.key === EMAIL_SEEN_STORAGE_KEY) showNotice(untrack(mail), untrack(pageOpen));
    };
    window.addEventListener("storage", seenInOtherWindow);
    return () => window.removeEventListener("storage", seenInOtherWindow);
  });

  return notice;
}
