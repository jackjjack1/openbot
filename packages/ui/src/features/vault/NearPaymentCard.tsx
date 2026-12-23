import { NEAR_RULE_DAILY_USD, type NearPendingPayment, type NearWalletStatus } from "@openbot/contracts/ipc";
import { Button } from "@openbot/ui";
import { createSignal, Show } from "solid-js";
import { useText } from "../../text";
import { NearDomainDialog } from "./near-wallet-dialogs";
import type { NearWalletActions } from "./near-wallet-parts";
import { createPaymentAnswer, PaymentAnswerCard, type PaymentVotes } from "./payment-answer";

export interface NearPaymentCardProps extends PaymentVotes {
  payment: NearPendingPayment;
  status: NearWalletStatus;
  actions: NearWalletActions;
}

export function NearPaymentCard(props: NearPaymentCardProps) {
  const { t } = useText();
  const [allowing, setAllowing] = createSignal(false);
  const answer = createPaymentAnswer(props);
  const waiting = () => {
    const signing = props.status.signing;
    if (!signing) return false;
    return signing.requestId === props.payment.requestId || signing.action === "auto-pay";
  };
  const canAllow = () => {
    const amountUsd = props.payment.amountUsd;
    if (props.payment.overLimit || amountUsd === null) return false;
    return amountUsd <= (NEAR_RULE_DAILY_USD.at(-1) ?? 0);
  };
  const allowed = (status: NearWalletStatus, dailyUsd: number) =>
    status.rules.some(
      (rule) =>
        rule.domain === props.payment.domain &&
        rule.dailyUsd === dailyUsd &&
        rule.recipients.includes(props.payment.recipient),
    );
  const subtitle = () =>
    [props.payment.domain, props.payment.reason, props.payment.overLimit && t("vault.near.overLimit")]
      .filter(Boolean)
      .join(" · ");

  async function allow(dailyUsd: number): Promise<NearWalletStatus> {
    const status = await props.actions.allowPayment({ requestId: props.payment.requestId, dailyUsd });
    if (status.error === null && allowed(status, dailyUsd)) answer.approve();
    return status;
  }

  const signingButtons = () => (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => void props.actions.cancelSigning()}>
        {t("common.cancel")}
      </Button>
      <Button type="button" size="sm" onClick={() => void props.actions.openSigning()}>
        {t("vault.near.openAgain")}
      </Button>
    </>
  );

  return (
    <>
      <PaymentAnswerCard
        answer={answer}
        domain={props.payment.domain}
        title={t("vault.near.payment", { amount: props.payment.amount, symbol: props.payment.symbol })}
        subtitle={subtitle()}
        allowable={canAllow()}
        onAllow={() => setAllowing(true)}
        waiting={waiting()}
        waitingLabel={t("vault.near.waitingShort")}
        waitingActions={signingButtons()}
      />
      <Show when={allowing()}>
        <NearDomainDialog
          status={props.status}
          actions={props.actions}
          mode="always"
          domain={props.payment.domain}
          min={props.payment.amountUsd ?? 0}
          onClose={() => setAllowing(false)}
          onSave={allow}
        />
      </Show>
    </>
  );
}
