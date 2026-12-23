import type { AttachmentSummary, EmailDraftRef, EmailMessageRef } from "@openbot/contracts/ipc";
import type { ComposeTemplate } from "./compose-templates";

const COMPOSE_MODES = ["new", "reply", "replyAll", "draft"] as const;
export type ComposeMode = (typeof COMPOSE_MODES)[number];

export function composeModeOf(value: string | undefined): ComposeMode {
  return COMPOSE_MODES.find((mode) => mode === value) ?? "new";
}

export interface ComposeSnapshot {
  accountId: string;
  from: string;
  other: string | null;
  to: string;
  cc: string;
  ccShown: boolean;
  bcc: string;
  bccShown: boolean;
  subject: string;
  text: string;
  template: ComposeTemplate | null;
  signatureId: string | null | undefined;
  attachments: AttachmentSummary[];
}

export interface ComposeSource {
  serverId: string;
  mode: ComposeMode;
  fixedAccount: boolean;
  replyTo: EmailMessageRef | null;
  threadRefs: EmailMessageRef[];
  replyAll: string[];
  savedDraft: Promise<EmailDraftRef | null> | null;
  editable: boolean;
  initial: ComposeSnapshot;
}

export function blankSnapshot(accountId: string, from: string, to: string): ComposeSnapshot {
  return {
    accountId,
    from,
    other: null,
    to,
    cc: "",
    ccShown: false,
    bcc: "",
    bccShown: false,
    subject: "",
    text: "",
    template: null,
    signatureId: undefined,
    attachments: [],
  };
}
