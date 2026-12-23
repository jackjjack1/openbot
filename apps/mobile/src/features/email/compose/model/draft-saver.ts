import type { EmailDraftRef, EmailMessageRef } from "@openbot/contracts/ipc";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { plainRef } from "./compose-reply";

export type DraftStatus = "saving" | "saved" | "failed";

export interface DraftContent {
  accountId: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  replyTo: EmailMessageRef | null;
}

export interface DraftSaver {
  save(content: DraftContent | null): void;
  flush(): Promise<boolean>;
  discard(): void;
  adopt(saved: Promise<EmailDraftRef | null>): void;
  detach(): Promise<EmailDraftRef | null>;
  mute(): void;
}

const DRAFT_DELAY_MS = 1_500;

export function draftContentKey(content: DraftContent | null): string {
  return JSON.stringify(content);
}

export function createDraftSaver(
  host: MobileEmailHost,
  initial: EmailDraftRef | null,
  onStatus: (status: DraftStatus | null) => void,
): DraftSaver {
  let saved = initial;
  let pending: DraftContent | null | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain = Promise.resolve(true);
  let muted = false;
  const mark = (status: DraftStatus | null) => {
    if (!muted) onStatus(status);
  };
  const erase = (ref: EmailDraftRef) =>
    host.deleteDraft({ accountId: ref.accountId, ref: plainRef(ref.ref) }).then(
      () => undefined,
      () => undefined,
    );
  const write = async (content: DraftContent | null) => {
    const current = saved;
    if (content === null) {
      saved = null;
      mark(null);
      if (current) await erase(current);
      return true;
    }
    const replaces = current && current.accountId === content.accountId ? current : null;
    mark("saving");
    try {
      const result = await host.saveDraft({
        accountId: content.accountId,
        from: content.from,
        to: [...content.to],
        cc: [...content.cc],
        ...(content.bcc.length > 0 ? { bcc: [...content.bcc] } : {}),
        subject: content.subject,
        text: content.text,
        replyTo: content.replyTo && plainRef(content.replyTo),
        replaces: replaces && plainRef(replaces.ref),
      });
      if (!result.ok) {
        if (replaces && result.error === "missing") saved = null;
        mark("failed");
        return false;
      }
      saved = { accountId: content.accountId, ref: plainRef(result.ref) };
      if (current && !replaces) await erase(current);
      mark("saved");
      return true;
    } catch {
      mark("failed");
      return false;
    }
  };
  const run = () => {
    clearTimeout(timer);
    timer = undefined;
    const content = pending;
    if (content === undefined) return chain;
    pending = undefined;
    chain = chain.then(() => write(content));
    return chain;
  };
  return {
    save(content) {
      pending = content;
      clearTimeout(timer);
      timer = setTimeout(run, DRAFT_DELAY_MS);
    },
    flush: run,
    discard() {
      pending = null;
      run();
    },
    adopt(found) {
      chain = chain.then(async (ok) => {
        const ref = await found.catch(() => null);
        saved ??= ref;
        return ok;
      });
    },
    detach() {
      clearTimeout(timer);
      timer = undefined;
      pending = undefined;
      muted = true;
      return chain.then(() => saved);
    },
    mute() {
      muted = true;
    },
  };
}
