import {
  VAULT_CARD_AMOUNT_LENGTH,
  type VaultCardLimitDraft,
  vaultCardLimitErrors,
} from "@openbot/contracts/vault-card-limit";
import { Field, Input } from "@openbot/ui";
import { useText } from "../../text";

const ERROR_TEXT = {
  invalid: "vault.near.budgetCustomInvalid",
  underPayment: "vault.cardLimit.underPayment",
  overDay: "vault.cardLimit.overDay",
} as const;

export function CardLimitFields(props: {
  draft: VaultCardLimitDraft;
  atLeastCents?: number | undefined;
  onChange: (draft: VaultCardLimitDraft) => void;
}) {
  const { t } = useText();
  const errorText = (field: keyof VaultCardLimitDraft) => {
    const error = vaultCardLimitErrors(props.draft, props.atLeastCents)[field];
    return error ? t(ERROR_TEXT[error]) : undefined;
  };
  return (
    <div class="vault-wide vault-limit-fields">
      <Field label={t("vault.cardLimit.payment")} error={errorText("payment")}>
        <Input
          inputmode="decimal"
          autocomplete="off"
          maxlength={VAULT_CARD_AMOUNT_LENGTH}
          value={props.draft.payment}
          onValueChange={(payment) => props.onChange({ ...props.draft, payment })}
        />
      </Field>
      <Field label={t("vault.cardLimit.day")} error={errorText("day")}>
        <Input
          inputmode="decimal"
          autocomplete="off"
          maxlength={VAULT_CARD_AMOUNT_LENGTH}
          value={props.draft.day}
          onValueChange={(day) => props.onChange({ ...props.draft, day })}
        />
      </Field>
    </div>
  );
}
