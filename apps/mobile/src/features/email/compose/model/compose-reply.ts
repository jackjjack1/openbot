import {
  canSendFromEmailAddress,
  type EmailAccount,
  type EmailMessage,
  type EmailMessageRef,
  type EmailPerson,
  emailDomainOf,
  emailReplyRecipient,
} from "@openbot/contracts/ipc";

const REPLY_PREFIX = /^re:\s/iu;

function replySubject(subject: string): string {
  return REPLY_PREFIX.test(subject) ? subject : `Re: ${subject}`;
}

export function addressesOf(account: { address: string; aliases: readonly string[] }): string[] {
  return [account.address, ...account.aliases];
}

export function newestDraft(messages: readonly EmailMessage[]): EmailMessage | undefined {
  return messages.findLast((message) => message.draft === true);
}

export function editableDraft(message: EmailMessage | undefined): EmailMessage | undefined {
  return message && message.attachments.length === 0 && !message.truncated ? message : undefined;
}

export function plainRef(ref: EmailMessageRef): EmailMessageRef {
  return { folderPath: ref.folderPath, uid: ref.uid };
}

export interface ReplyTarget {
  to: string;
  subject: string;
  replyTo: EmailMessageRef | null;
}

export function replyTarget(messages: readonly EmailMessage[]): ReplyTarget {
  const incoming = messages.findLast((message) => !message.outgoing);
  const last = messages.at(-1);
  const person: EmailPerson | undefined = incoming ? emailReplyRecipient(incoming) : (last?.to[0] ?? last?.from);
  return {
    to: person?.address ?? "",
    subject: replySubject(last?.subject ?? ""),
    replyTo: last ? plainRef(last.ref) : null,
  };
}

export function sendableFrom(account: EmailAccount | undefined, address: string): string {
  if (!account) return address;
  return canSendFromEmailAddress(account, address) ? address : account.address;
}

export function otherAddress(account: EmailAccount, typed: string): string {
  const trimmed = typed.trim();
  if (trimmed === "") return "";
  return trimmed.includes("@") ? trimmed : `${trimmed}@${emailDomainOf(account.address)}`;
}
