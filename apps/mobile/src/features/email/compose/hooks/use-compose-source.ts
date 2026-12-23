import {
  EMAIL_LIMITS,
  type EmailAccount,
  type EmailMessage,
  type EmailMessageRef,
  type EmailOverview,
  emailReplyAllAddresses,
  emailReplyFrom,
} from "@openbot/contracts/ipc";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailHost } from "@/features/email/hooks/use-email-host";
import { useEmailOverview } from "@/features/email/hooks/use-email-overview";
import { sentMessages } from "@/features/email/model/email-model";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { editableDraft, newestDraft, plainRef, replyTarget, sendableFrom } from "../model/compose-reply";
import { forgetComposeRestore, readComposeRestore } from "../model/compose-restore";
import { blankSnapshot, type ComposeMode, type ComposeSource } from "../model/compose-state";
import { addressList, validAddresses, withRecipients } from "../model/compose-text";

export interface ComposeParams {
  serverId: string;
  mode: ComposeMode;
  accountId: string | undefined;
  refs: string | undefined;
  to: string | undefined;
  subject?: string;
  restore: string | undefined;
}

export type ComposeSourceState =
  | { kind: "loading" }
  | { kind: "failed"; retry: () => void }
  | { kind: "unavailable" }
  | { kind: "noAccount" }
  | { kind: "ready"; key: string; source: ComposeSource };

function isRef(value: unknown): value is EmailMessageRef {
  return (
    typeof value === "object" &&
    value !== null &&
    "folderPath" in value &&
    typeof value.folderPath === "string" &&
    value.folderPath.length > 0 &&
    "uid" in value &&
    typeof value.uid === "number" &&
    Number.isInteger(value.uid) &&
    value.uid > 0
  );
}

function refsFrom(value: unknown): EmailMessageRef[] {
  return Array.isArray(value) ? value.filter(isRef).map(plainRef).slice(-EMAIL_LIMITS.threadMessages) : [];
}

function parseRefs(text: string | undefined): EmailMessageRef[] {
  if (!text) return [];
  try {
    return refsFrom(JSON.parse(text));
  } catch {
    return [];
  }
}

function suggestRefs(messages: readonly EmailMessage[]): EmailMessageRef[] {
  return sentMessages(messages)
    .slice(-EMAIL_LIMITS.suggestThread)
    .map((message) => plainRef(message.ref));
}

function newSource(params: ComposeParams, account: EmailAccount): ComposeSource {
  const to = addressList(params.to ?? "").join(", ");
  return {
    serverId: params.serverId,
    mode: "new",
    fixedAccount: false,
    replyTo: null,
    threadRefs: [],
    replyAll: [],
    savedDraft: null,
    editable: true,
    initial: { ...blankSnapshot(account.id, account.address, to), subject: params.subject ?? "" },
  };
}

function replySource(params: ComposeParams, account: EmailAccount, messages: readonly EmailMessage[]): ComposeSource {
  const sent = sentMessages(messages);
  const target = replyTarget(sent);
  const existing = editableDraft(newestDraft(messages));
  const picked = existing?.from.address;
  const from = picked && sendableFrom(account, picked) === picked ? picked : emailReplyFrom(account, sent);
  const replyAll = emailReplyAllAddresses(account, sent, [target.to, from]);
  const savedCc = validAddresses(existing?.cc.map((person) => person.address) ?? []);
  const cc = params.mode === "replyAll" ? withRecipients(savedCc, replyAll) : savedCc;
  const bcc = validAddresses(existing?.bcc?.map((person) => person.address) ?? []);
  return {
    serverId: params.serverId,
    mode: params.mode,
    fixedAccount: true,
    replyTo: target.replyTo,
    threadRefs: suggestRefs(messages),
    replyAll,
    savedDraft: existing ? Promise.resolve({ accountId: account.id, ref: plainRef(existing.ref) }) : null,
    editable: true,
    initial: {
      ...blankSnapshot(account.id, from, target.to),
      cc: cc.join(", "),
      ccShown: cc.length > 0,
      bcc: bcc.join(", "),
      bccShown: bcc.length > 0,
      subject: target.subject,
      text: existing?.text ?? "",
    },
  };
}

function draftSource(params: ComposeParams, account: EmailAccount, messages: readonly EmailMessage[]): ComposeSource {
  const message = newestDraft(messages) ?? messages.at(-1);
  const cc = validAddresses(message?.cc.map((person) => person.address) ?? []);
  const bcc = validAddresses(message?.bcc?.map((person) => person.address) ?? []);
  return {
    serverId: params.serverId,
    mode: "draft",
    fixedAccount: true,
    replyTo: null,
    threadRefs: suggestRefs(messages),
    replyAll: [],
    savedDraft: message ? Promise.resolve({ accountId: account.id, ref: plainRef(message.ref) }) : null,
    editable: editableDraft(message) !== undefined,
    initial: {
      ...blankSnapshot(
        account.id,
        sendableFrom(account, message?.from.address ?? ""),
        (message?.to.map((person) => person.address) ?? []).join(", "),
      ),
      cc: cc.join(", "),
      ccShown: cc.length > 0,
      bcc: bcc.join(", "),
      bccShown: bcc.length > 0,
      subject: message?.subject ?? "",
      text: message?.text ?? "",
    },
  };
}

function accountFor(overview: EmailOverview | undefined, accountId: string | undefined): EmailAccount | undefined {
  const accounts = overview?.accounts ?? [];
  return (
    accounts.find((account) => account.id === (accountId ?? overview?.defaultAccountId)) ??
    (accountId ? undefined : accounts[0])
  );
}

export function useComposeSource(params: ComposeParams): ComposeSourceState {
  const [restored] = useState(() => readComposeRestore(params.restore));
  useEffect(() => () => forgetComposeRestore(params.restore), [params.restore]);
  const access = useEmailAccess(params.serverId);
  const host = useEmailHost(params.serverId);
  const queryScope = useQueryScope();
  const overview = useEmailOverview(params.serverId);
  const refs = useMemo(() => parseRefs(params.refs), [params.refs]);
  const threaded = params.mode !== "new" && restored === undefined;
  const thread = useQuery({
    queryKey: [...queryKeys.emailComposeThread(queryScope, params.serverId), params.accountId, refs, access.drafts],
    enabled: host !== null && threaded && refs.length > 0 && Boolean(params.accountId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: () => {
      if (!host || !params.accountId) throw new Error("Email is not available.");
      return host.thread({ accountId: params.accountId, refs, ...(access.drafts ? { drafts: true } : {}) });
    },
  });
  const account = accountFor(overview.data, params.accountId);
  const messages = thread.data?.messages;
  const source = useMemo(() => {
    if (restored || !account) return restored;
    if (!threaded) return newSource(params, account);
    if (!messages || messages.length === 0) return undefined;
    return params.mode === "draft" ? draftSource(params, account, messages) : replySource(params, account, messages);
  }, [restored, account, threaded, messages, params]);

  if (access.disabled) return { kind: "unavailable" };
  if (source) return { kind: "ready", key: params.restore ?? `${params.mode}:${params.accountId ?? ""}`, source };
  if (!access.available) return { kind: "unavailable" };
  if (overview.isError) return { kind: "failed", retry: () => void overview.refetch() };
  if (overview.data && !account) return { kind: "noAccount" };
  if (threaded && (refs.length === 0 || thread.isError || (thread.data && thread.data.messages.length === 0)))
    return { kind: "failed", retry: () => void thread.refetch() };
  return { kind: "loading" };
}
