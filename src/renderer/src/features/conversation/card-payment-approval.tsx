import type {
  AgentApproval,
  ServerSummary,
  VaultCardLimit,
  VaultCardPayment,
  VaultCardSummary,
} from "@openbot/contracts/ipc";
import { VAULT_V5_CAPABILITY } from "@openbot/contracts/team-protocol/vault-v5";
import { createEffect, createMemo, Show } from "solid-js";
import { serverCanAdminister } from "../servers/server-capabilities";
import { createVaultStore } from "../vault/stores/vault-store";
import { desktopVaultCalls, hostVaultCalls } from "../vault/vault-port";
import { CardPaymentCard } from "./conversation-cards";
import type { ConversationRuntime } from "./conversation-runtime";

type ApprovalAnswer = () => Promise<boolean>;

export async function answerShownApproval(
  shown: AgentApproval,
  current: AgentApproval | null | undefined,
  answer: ApprovalAnswer,
): Promise<boolean> {
  return current?.requestId === shown.requestId ? answer() : false;
}

export interface PendingCardPayment {
  payment: VaultCardPayment;
  card: VaultCardSummary;
}

export function useCardPaymentApproval(
  server: () => ServerSummary | undefined,
  runtime: () => ConversationRuntime | undefined,
) {
  const hostId = createMemo(() => {
    const current = server();
    return serverCanAdminister(current, VAULT_V5_CAPABILITY) ? current.id : null;
  });
  const local = createMemo(() => server()?.kind === "local");
  const calls = createMemo(() => {
    const provided = runtime();
    if (provided) return provided.vaultCalls ?? null;
    const id = hostId();
    if (id === null) return null;
    return local() ? desktopVaultCalls() : hostVaultCalls(id, false);
  });
  const store = createMemo(() => {
    const current = calls();
    return current ? createVaultStore(current) : null;
  });
  createEffect(store, (current) => {
    if (!current) return;
    const stop = current.subscribe();
    void current.refresh().catch(() => undefined);
    return stop;
  });

  const pending = (approval: AgentApproval): PendingCardPayment | undefined => {
    if (approval.kind !== "permissions") return undefined;
    const vault = store()?.state.vault;
    const requestId = String(approval.requestId);
    const payment = vault?.cardPayments?.find((candidate) => candidate.requestId === requestId);
    const card = vault?.items.find((item) => item.kind === "card" && item.id === payment?.cardId);
    if (!payment || card?.kind !== "card") return undefined;
    return {
      payment: { ...payment, frames: [...payment.frames] },
      card: { ...card, ...(card.limit ? { limit: { ...card.limit } } : {}) },
    };
  };
  const ownsServer = () => local() || server()?.role === "owner";
  const saveLimit = async (card: VaultCardSummary, limit: VaultCardLimit) => {
    await store()?.save({
      kind: "card",
      id: card.id,
      label: card.label,
      nameOnCard: card.nameOnCard,
      expMonth: card.expMonth,
      expYear: card.expYear,
      billingContactId: card.billingContactId,
      number: null,
      securityCode: null,
      limit,
    });
  };
  const limitSaver = (card: VaultCardSummary) =>
    ownsServer() ? (limit: VaultCardLimit) => saveLimit(card, limit) : undefined;
  const card = (approval: AgentApproval, onApprove: ApprovalAnswer, onReject: ApprovalAnswer) => {
    const waits = createMemo(() => pending(approval) !== undefined);
    if (!waits()) return undefined;
    return (
      <Show when={pending(approval)}>
        {(current) => (
          <CardPaymentCard
            payment={current().payment}
            card={current().card}
            onSaveLimit={limitSaver(current().card)}
            onApprove={onApprove}
            onReject={onReject}
          />
        )}
      </Show>
    );
  };
  return { pending, limitSaver, card };
}
