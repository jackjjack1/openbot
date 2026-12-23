import { Button, Checkbox, toast } from "@openbot/ui";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { useText } from "@openbot/ui/text";
import { createSignal, createUniqueId, For, Match, onCleanup, Show, Switch } from "solid-js";
import type { OnboardingAvatarVariant } from "./onboarding-avatars";

export interface AnalyticsConsentRowProps {
  checked: boolean;
  disabled?: boolean;
  agents: readonly OnboardingAvatarVariant[];
  onChange: (enabled: boolean) => void;
  class?: string;
  compact?: boolean;
}

export interface ConsentNoticeProps {
  onOpenTerms: () => void;
  onOpenPrivacy: () => void;
}

const TERMS_MARKER = "";
const PRIVACY_MARKER = "";
const MARKER_PATTERN = /(|)/;

const THANKS_MS = 2400;

export function AnalyticsConsentRow(props: AnalyticsConsentRowProps) {
  const { t } = useText();
  const inputId = createUniqueId();
  const detailId = createUniqueId();
  const [thanks, setThanks] = createSignal({ round: 0, showing: false });
  let thanksTimer: ReturnType<typeof setTimeout> | undefined;
  let thanksToast: ReturnType<typeof toast> | undefined;
  onCleanup(() => clearTimeout(thanksTimer));
  const change = (enabled: boolean) => {
    props.onChange(enabled);
    clearTimeout(thanksTimer);
    if (!enabled) {
      if (thanksToast !== undefined) toast.dismiss(thanksToast);
      setThanks({ round: thanks().round, showing: false });
      return;
    }
    const round = thanks().round + 1;
    setThanks({ round, showing: true });
    if (round === 1) {
      thanksToast = toast(t("onboarding.consent.thanksToast"), {
        description: t("onboarding.consent.thanksToastDetail"),
      });
    }
    thanksTimer = setTimeout(() => setThanks({ round, showing: false }), THANKS_MS);
  };
  const detailClass = () => (props.compact ? "sr-only" : undefined);
  const rowClass = () => (props.class ? `first-run-choice-improve ${props.class}` : "first-run-choice-improve");
  return (
    <label class={rowClass()} for={inputId} data-swapped={thanks().round > 0 ? "" : undefined}>
      <Checkbox
        id={inputId}
        aria-label={t("onboarding.consent.analyticsTitle")}
        aria-describedby={detailId}
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => change(event.currentTarget.checked)}
      />
      <span class="first-run-choice-improve-text">
        <strong>
          <Show
            when={thanks().showing}
            fallback={<span class="first-run-choice-improve-title">{t("onboarding.consent.analyticsTitle")}</span>}
          >
            <span class="first-run-choice-improve-title">{t("onboarding.consent.thanksTitle")}</span>
          </Show>
        </strong>
        <span id={detailId} class={detailClass()}>
          {t("onboarding.consent.analyticsDetail")}
        </span>
      </span>
      <Show when={thanks().showing && thanks().round} keyed>
        <span class="first-run-choice-improve-pop" aria-hidden="true">
          <For each={props.agents}>
            {(member) => (
              <AgentAvatar seed={member.seed} hue={member.hue} motion="always" class="first-run-choice-improve-agent" />
            )}
          </For>
        </span>
      </Show>
    </label>
  );
}

export function ConsentNotice(props: ConsentNoticeProps) {
  const { t } = useText();
  const parts = () =>
    t("onboarding.consent.notice", { terms: TERMS_MARKER, privacy: PRIVACY_MARKER })
      .split(MARKER_PATTERN)
      .filter(Boolean);
  return (
    <p class="first-run-consent-notice">
      <For each={parts()}>
        {(part) => (
          <Switch fallback={part}>
            <Match when={part === TERMS_MARKER}>
              <Button type="button" variant="link" class="first-run-consent-link" onClick={() => props.onOpenTerms()}>
                {t("onboarding.consent.termsLink")}
              </Button>
            </Match>
            <Match when={part === PRIVACY_MARKER}>
              <Button type="button" variant="link" class="first-run-consent-link" onClick={() => props.onOpenPrivacy()}>
                {t("onboarding.consent.privacyLink")}
              </Button>
            </Match>
          </Switch>
        )}
      </For>
    </p>
  );
}
