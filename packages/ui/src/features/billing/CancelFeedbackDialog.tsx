import {
  CANCEL_COMMENT_LIMIT,
  CANCEL_REASONS,
  type CancelFeedback,
  type CancelReason,
} from "@openbot/contracts/cancel-feedback";
import type { AppTextKey } from "@openbot/i18n";
import { ConfirmDialog, Field, RadioGroup, Textarea } from "@openbot/ui";
import type { JSX } from "@solidjs/web";
import { createEffect, createStore, For, Show } from "solid-js";
import { useText } from "../../text";
import "./cancel-feedback-dialog.css";

const REASON_TEXT = {
  too_expensive: { label: "billing.cancelReason.price", question: "billing.cancelReason.priceQuestion" },
  unused: { label: "billing.cancelReason.unused", question: "billing.cancelReason.unusedQuestion" },
  missing_features: { label: "billing.cancelReason.missing", question: "billing.cancelReason.missingQuestion" },
  low_quality: { label: "billing.cancelReason.quality", question: "billing.cancelReason.qualityQuestion" },
  too_complex: { label: "billing.cancelReason.complex", question: "billing.cancelReason.complexQuestion" },
  switched_service: { label: "billing.cancelReason.switched", question: "billing.cancelReason.switchedQuestion" },
  other: { label: "billing.cancelReason.other", question: "billing.cancelReason.otherQuestion" },
} as const satisfies Record<CancelReason, { label: AppTextKey; question: AppTextKey }>;

export interface CancelFeedbackDialogProps {
  title: string;
  description: JSX.Element;
  confirmLabel: string;
  keepLabel: string;
  pending: boolean;
  error: string | null;
  restoreFocusTarget?: HTMLElement | undefined;
  onKeep: () => void;
  onConfirm: (feedback: CancelFeedback | null) => void;
}

export function CancelFeedbackDialog(props: CancelFeedbackDialogProps): JSX.Element {
  const { t } = useText();
  const [answer, setAnswer] = createStore<{ reason: CancelReason | null; comment: string }>({
    reason: null,
    comment: "",
  });
  createEffect(
    () => props.error,
    (error) => {
      if (!error) return;
      const frame = requestAnimationFrame(() =>
        document.querySelector(".cancel-feedback [role='alert']")?.scrollIntoView({ block: "nearest" }),
      );
      return () => cancelAnimationFrame(frame);
    },
  );
  const pick = (value: string) => {
    const reason = CANCEL_REASONS.find((entry) => entry === value);
    if (!reason) return;
    setAnswer((draft) => {
      draft.reason = reason;
    });
  };
  const feedback = (): CancelFeedback | null => {
    if (!answer.reason) return null;
    const comment = answer.comment.trim();
    return { reason: answer.reason, ...(comment ? { comment } : {}) };
  };

  return (
    <ConfirmDialog
      open
      class="cancel-feedback"
      title={props.title}
      description={props.description}
      confirmLabel={props.confirmLabel}
      confirmIcon={false}
      cancelLabel={props.keepLabel}
      pendingLabel={t("billing.lifecycle.saving")}
      pending={props.pending}
      error={props.error ?? undefined}
      initialFocus="cancel"
      restoreFocusTarget={props.restoreFocusTarget}
      onCancel={() => props.onKeep()}
      onConfirm={() => props.onConfirm(feedback())}
    >
      <RadioGroup.Root
        class="cancel-feedback-reasons"
        value={answer.reason ?? ""}
        disabled={props.pending}
        onChange={pick}
      >
        <RadioGroup.Label class="cancel-feedback-question">
          {t("billing.cancelReason.title")} <span>{t("billing.cancelReason.optional")}</span>
        </RadioGroup.Label>
        <div class="cancel-feedback-list">
          <For each={CANCEL_REASONS}>
            {(reason) => (
              <div class="cancel-feedback-reason" data-chosen={answer.reason === reason ? "" : undefined}>
                <RadioGroup.Item value={reason} class="cancel-feedback-option">
                  <RadioGroup.ItemInput />
                  <RadioGroup.ItemControl class="cancel-feedback-radio" />
                  <RadioGroup.ItemLabel class="cancel-feedback-label">
                    {t(REASON_TEXT[reason].label)}
                  </RadioGroup.ItemLabel>
                </RadioGroup.Item>
                <Show when={answer.reason === reason}>
                  <Field label={t(REASON_TEXT[reason].question)} class="cancel-feedback-comment">
                    <Textarea
                      value={answer.comment}
                      rows={2}
                      maxlength={CANCEL_COMMENT_LIMIT}
                      disabled={props.pending}
                      onValueChange={(comment) =>
                        setAnswer((draft) => {
                          draft.comment = comment;
                        })
                      }
                    />
                  </Field>
                </Show>
              </div>
            )}
          </For>
        </div>
      </RadioGroup.Root>
    </ConfirmDialog>
  );
}
