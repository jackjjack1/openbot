import {
  checkVaultCardLimit,
  VAULT_CARD_LIMIT_MAX_CENTS,
  type VaultCardLimit,
  type VaultCardPayment,
  type VaultCardSummary,
} from "@openbot/contracts/ipc";
import { vaultCardLimitDraft, vaultCardLimitOf } from "@openbot/contracts/vault-card-limit";
import { Button, Text } from "@openbot/ui";
import { createSignal, Show, untrack } from "solid-js";
import { useText } from "../../text";
import { CardLimitFields } from "./card-limit-fields";
import { NearFailure, NearWalletDialog, SiteIcon } from "./near-wallet-parts";
import { createPaymentAnswer, PaymentAnswerCard, type PaymentVotes } from "./payment-answer";
import { VAULT_BRAND_NAME } from "./VaultPanel";

export interface CardPaymentCardProps extends PaymentVotes {
  payment: VaultCardPayment;
  card: VaultCardSummary;
  onSaveLimit?: ((limit: VaultCardLimit) => Promise<void>) | undefined;
}

const hostOf = (site: string) => (URL.canParse(site) ? new URL(site).host : site);

function AlwaysAllowDialog(props: {
  payment: VaultCardPayment;
  card: VaultCardSummary;
  cardName: string;
  amountCents: number;
  onSave: (limit: VaultCardLimit) => Promise<void>;
  onClose: () => void;
}) {
  const { t, errorMessage } = useText();
  const site = () => hostOf(props.payment.site);
  const [draft, setDraft] = createSignal(untrack(() => vaultCardLimitDraft(props.card.limit, props.amountCents)));
  const [saving, setSaving] = createSignal(false);
  const [failure, setFailure] = createSignal<string | null>(null);
  const limit = () => vaultCardLimitOf(draft(), props.amountCents);

  async function save() {
    const next = limit();
    if (!next || saving()) return;
    setSaving(true);
    setFailure(null);
    try {
      await props.onSave(next);
      props.onClose();
    } catch (error) {
      setFailure(errorMessage(error, t("vault.failed")));
      setSaving(false);
    }
  }

  return (
    <NearWalletDialog
      title={t("vault.near.alwaysTitle", { domain: site() })}
      logo={<SiteIcon domain={site()} />}
      busy={saving()}
      onClose={props.onClose}
      onSubmit={() => void save()}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={saving()} onClick={props.onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={!limit() || saving()} loading={saving()} loadingLabel={t("common.saving")}>
            {t("prompt.approval.alwaysAllow")}
          </Button>
        </>
      }
    >
      <Text>{t("vault.cardPayment.alwaysBody", { card: props.cardName, site: site() })}</Text>
      <CardLimitFields draft={draft()} atLeastCents={props.amountCents} onChange={setDraft} />
      <NearFailure text={failure()} />
    </NearWalletDialog>
  );
}

export function CardPaymentCard(props: CardPaymentCardProps) {
  const { t, format } = useText();
  const [allowing, setAllowing] = createSignal(false);
  const answer = createPaymentAnswer(props);
  const site = () => hostOf(props.payment.site);
  const maskedCard = () =>
    t("vault.maskedCard", {
      brand: props.card.brand ? VAULT_BRAND_NAME[props.card.brand] : t("vault.kind.card"),
      last4: props.card.last4,
    });
  const allowableAmount = () => {
    const { amountCents } = props.payment;
    if (!props.onSaveLimit || amountCents === null || amountCents > VAULT_CARD_LIMIT_MAX_CENTS) return undefined;
    return checkVaultCardLimit(props.card, amountCents) === "allowed" ? undefined : amountCents;
  };

  async function allow(limit: VaultCardLimit) {
    await props.onSaveLimit?.(limit);
    answer.approve();
  }

  const title = () => {
    const { amountCents } = props.payment;
    if (amountCents === null) return t("vault.cardPayment.noAmount", { site: site() });
    return t("vault.cardPayment.title", { amount: format.currencyUsd(amountCents / 100), site: site() });
  };
  const subtitle = () => [props.payment.item, maskedCard()].filter(Boolean).join(" · ");

  return (
    <>
      <PaymentAnswerCard
        answer={answer}
        domain={site()}
        title={title()}
        subtitle={subtitle()}
        allowable={allowableAmount() !== undefined}
        onAllow={() => setAllowing(true)}
      >
        <Show when={props.payment.frames.length > 0}>
          <Text as="p" variant="body-sm">
            {t("status.agent.vaultCardFillFrames", { origins: props.payment.frames.join(", ") })}
          </Text>
        </Show>
      </PaymentAnswerCard>
      <Show when={allowing()}>
        <AlwaysAllowDialog
          payment={props.payment}
          card={props.card}
          cardName={props.card.label || maskedCard()}
          amountCents={props.payment.amountCents ?? 0}
          onSave={allow}
          onClose={() => setAllowing(false)}
        />
      </Show>
    </>
  );
}
