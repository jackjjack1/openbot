import type { EmailDraftRef, EmailSendInput, EmailSendResult } from "@openbot/contracts/ipc";
import type { useToast } from "heroui-native";
import { AppState } from "react-native";
import { EMAIL_ERROR_KEYS } from "@/features/email/accounts/email-account-text";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { clearSendStatus, recipientsOf, showSending, showSent } from "@/features/email/model/send-status";
import { currentText } from "@/shared/lib/text";
import { plainRef } from "./compose-reply";

const UNDO_SEND_MS = 5_000;

type ToastManager = ReturnType<typeof useToast>["toast"];

export interface QueuedEmail {
  id: number;
  serverId: string;
  host: MobileEmailHost;
  input: EmailSendInput;
  draft: Promise<EmailDraftRef | null>;
  toast: ToastManager;
  onSent: () => void;
  restore: (draft: Promise<EmailDraftRef | null>) => void;
}

interface QueuedSend extends QueuedEmail {
  timer: ReturnType<typeof setTimeout> | undefined;
}

const queued = new Set<QueuedSend>();
let watchingApp = false;

function watchApp(): void {
  if (watchingApp) return;
  watchingApp = true;
  AppState.addEventListener("change", (state) => {
    if (state === "background") for (const entry of [...queued]) deliver(entry);
  });
}

async function sendWithDraft(entry: QueuedSend): Promise<EmailSendResult> {
  const draft = await entry.draft.catch(() => null);
  if (draft === null) return entry.host.send(entry.input);
  if (draft.accountId === entry.input.accountId) return entry.host.send({ ...entry.input, draft: plainRef(draft.ref) });
  const result = await entry.host.send(entry.input);
  if (result.ok)
    void entry.host.deleteDraft({ accountId: draft.accountId, ref: plainRef(draft.ref) }).catch(() => undefined);
  return result;
}

function deliver(entry: QueuedSend): void {
  if (!queued.delete(entry)) return;
  clearTimeout(entry.timer);
  const undelivered = (description: string) => {
    const { t } = currentText();
    clearSendStatus(entry.id);
    entry.toast.show({ variant: "danger", label: t("mobile.emailCompose.failed"), description });
    entry.restore(entry.draft.catch(() => null));
  };
  void sendWithDraft(entry)
    .then((result) => {
      const { t } = currentText();
      if (result.ok) {
        showSent(entry.id);
        entry.onSent();
      } else undelivered(t(EMAIL_ERROR_KEYS[result.error]));
    })
    .catch((error: unknown) => {
      const { t, errorMessage } = currentText();
      undelivered(errorMessage(error, t("mobile.emailCompose.failed")));
    });
}

function undoSend(id: number): void {
  const entry = [...queued].find((candidate) => candidate.id === id);
  if (!entry || !queued.delete(entry)) return;
  clearTimeout(entry.timer);
  clearSendStatus(id);
  entry.restore(entry.draft);
}

export function queueEmailSend(email: QueuedEmail): void {
  watchApp();
  const entry: QueuedSend = { ...email, timer: undefined };
  queued.add(entry);
  showSending(
    {
      kind: "sending",
      id: entry.id,
      serverId: entry.serverId,
      recipients: recipientsOf([...entry.input.to, ...entry.input.cc, ...(entry.input.bcc ?? [])]),
      endsAt: Date.now() + UNDO_SEND_MS,
    },
    undoSend,
  );
  entry.timer = setTimeout(() => deliver(entry), UNDO_SEND_MS);
}
