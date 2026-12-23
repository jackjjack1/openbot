import type { AppLogoVariant } from "@openbot/brand";
import { Button } from "@openbot/ui";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { useText } from "@openbot/ui/text";
import { For, Show } from "solid-js";
import type { OnboardingAvatarVariant } from "./onboarding-avatars";

const SCRIBBLE_POINTS =
  "3 10 10 4 13 10 21 4 24 10 32 4 35 10 43 4 46 10 54 4 57 10 65 4 68 10 76 4 79 10 87 4 90 10 98 4 101 10 109 4";

interface FirstRunLaunchProps {
  team: readonly OnboardingAvatarVariant[];
  variant: AppLogoVariant;
  downloading: boolean;
  saveStatus?: string | undefined;
  progress: number | null;
  cancellable: boolean;
  onCancel?: () => void;
}

export function FirstRunLaunch(props: FirstRunLaunchProps) {
  const { t } = useText();
  const label = () =>
    props.downloading ? t("onboarding.launch.downloading") : (props.saveStatus ?? t("onboarding.opening"));
  const percent = () =>
    props.downloading && props.progress !== null && Number.isFinite(props.progress)
      ? Math.min(100, Math.max(0, props.progress))
      : null;
  const cancel = () => (props.cancellable ? props.onCancel : undefined);

  return (
    <div class="first-run-launch" data-variant={props.variant}>
      <div class="first-run-launch-stage">
        <div class="first-run-launch-team" aria-hidden="true">
          <For each={props.team}>
            {(member) => (
              <span class="first-run-launch-member">
                <AgentAvatar
                  seed={member.seed}
                  hue={member.hue}
                  motion="idle"
                  animationOffset={member.animationOffset}
                  followPointer
                  class="first-run-launch-avatar"
                />
              </span>
            )}
          </For>
        </div>
        <div class="first-run-launch-loader">
          <div
            class="first-run-launch-progress"
            role="progressbar"
            aria-label={label()}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent() ?? undefined}
            data-known={percent() === null ? "false" : "true"}
            style={{ "--first-run-launch-percent": String((percent() ?? 0) / 100) }}
          >
            <svg class="first-run-launch-scribble" viewBox="0 0 112 14" aria-hidden="true">
              <polyline class="first-run-launch-track" points={SCRIBBLE_POINTS} pathLength="1" />
              <polyline class="first-run-launch-fill" points={SCRIBBLE_POINTS} pathLength="1" />
            </svg>
          </div>
          <p class="first-run-launch-label" role="status">
            {label()}
          </p>
          <Show when={cancel()}>
            {(onCancel) => (
              <Button class="first-run-launch-cancel" variant="ghost" size="sm" onClick={() => onCancel()()}>
                {t("common.cancel")}
              </Button>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}
