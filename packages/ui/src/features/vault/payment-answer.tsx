import { classifyFailure } from "@openbot/telemetry";
import { Button, toast } from "@openbot/ui";
import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import { useText } from "../../text";
import { createAnswerHold, type HoldAnswer } from "../conversation/answer-hold";
import { ResultWave } from "../conversation/ResultWave";
import { type AnswerStep, answerTransition } from "../conversation/result-waves";
import { UiBlockCard } from "../conversation/ui-blocks/UiBlockCard";
import { SiteIcon } from "./near-wallet-parts";

export interface PaymentVotes {
  onApprove: () => Promise<boolean>;
  onReject: () => Promise<boolean>;
  onHold?: HoldAnswer;
}

export function createPaymentAnswer(votes: PaymentVotes) {
  const { t, errorMessage } = useText();
  const [submitting, setSubmitting] = createSignal(false);
  const hold = createAnswerHold(() => votes.onHold);

  async function answer(vote: () => Promise<boolean>, step: Exclude<AnswerStep, "pending">) {
    if (submitting()) return;
    setSubmitting(true);
    hold.begin();
    try {
      if (await vote()) {
        hold.answered(step);
        return;
      }
    } catch (error) {
      toast.error(errorMessage(error, t("prompt.approval.answerFailed")), {
        report: { operation: "turn", source: "system", cause_code: classifyFailure(error) },
      });
    }
    setSubmitting(false);
    hold.release();
  }

  return {
    submitting,
    step: hold.step,
    settle: hold.settle,
    approve: () => void answer(votes.onApprove, "accepted"),
    reject: () => void answer(votes.onReject, "declined"),
  };
}

export interface PaymentAnswerCardProps {
  answer: ReturnType<typeof createPaymentAnswer>;
  domain: string;
  title: string;
  subtitle: string;
  allowable: boolean;
  onAllow: () => void;
  waiting?: boolean;
  waitingLabel?: string;
  waitingActions?: JSX.Element;
  children?: JSX.Element;
}

export function PaymentAnswerCard(props: PaymentAnswerCardProps) {
  const { t } = useText();
  const submitting = () => props.answer.submitting();
  const icon = () => <SiteIcon domain={props.domain} class="ui-block-icon" />;
  const buttons = () => (
    <Show when={!props.waiting} fallback={props.waitingActions}>
      <Button type="button" variant="secondary" size="sm" disabled={submitting()} onClick={() => props.answer.reject()}>
        {t("vault.near.reject")}
      </Button>
      <Show when={props.allowable}>
        <Button type="button" variant="secondary" size="sm" disabled={submitting()} onClick={() => props.onAllow()}>
          {t("prompt.approval.alwaysAllow")}
        </Button>
      </Show>
      <Button type="button" size="sm" disabled={submitting()} onClick={() => props.answer.approve()}>
        {t("vault.near.approve")}
      </Button>
    </Show>
  );
  const pendingCard = () => (
    <UiBlockCard
      class="near-chat-card"
      status="pending"
      icon={icon()}
      title={props.title}
      subtitle={props.subtitle}
      busy={submitting() && !props.waiting}
      waiting={props.waiting}
      waitingLabel={props.waitingLabel}
      inlineActions
      actions={buttons()}
    >
      {props.children}
    </UiBlockCard>
  );
  const answeredCard = (accepted: boolean) => (
    <UiBlockCard
      class="near-chat-card"
      status={accepted ? "answered" : "closed"}
      outcome={t(accepted ? "vault.near.approved" : "vault.near.rejected")}
      outcomeBadge
      icon={icon()}
      title={props.title}
      subtitle={props.subtitle}
    />
  );
  const card = (step: () => AnswerStep) => {
    const answered = () => answeredCard(step() === "accepted");
    return (
      <Show when={step() === "pending"} fallback={answered()}>
        {pendingCard()}
      </Show>
    );
  };

  return (
    <ResultWave step={props.answer.step()} transition={answerTransition} render={card} onSettle={props.answer.settle} />
  );
}
