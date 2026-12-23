import { ProviderLogo } from "@openbot/brand";
import { Bubble, BubbleContent, Button, Check, CircleAlert } from "@openbot/ui";
import { type ProviderPickerOption, SetupProgress } from "@openbot/ui/components/ProviderPicker";
import { useText } from "@openbot/ui/text";
import { For, Match, Show, Switch } from "solid-js";

export type SetupProviderPhase = "download" | "setup" | "sign-in" | "connecting" | "connected" | "failed";

export function setupProviderPhase(option: ProviderPickerOption, error: string): SetupProviderPhase {
  const runtime = option.runtimeStatus?.phase;
  if (option.state === "available" && runtime !== "downloading" && runtime !== "finishing") return "connected";
  if (error || runtime === "download-error") return "failed";
  if (runtime === "downloading" || runtime === "not-downloaded") return "download";
  if (runtime === "finishing" || option.state === "checking") return "setup";
  if (option.connectionState === "connecting") return "connecting";
  if (option.state === "error" || option.state === "outdated") return "failed";
  return "sign-in";
}

interface SetupProviderStatusProps {
  option: ProviderPickerOption;
  error: string;
  reason: string;
  browser: boolean;
  disabled: boolean;
  onAction?: (() => void) | undefined;
  onCancel?: (() => void) | undefined;
}

export function SetupProviderStatus(props: SetupProviderStatusProps) {
  const { t, sourceText } = useText();
  const phase = () => setupProviderPhase(props.option, props.error);
  const installing = () => phase() === "download" || props.option.runtimeStatus?.phase === "finishing";
  const failure = () => {
    if (props.error) return props.error;
    const message = props.option.runtimeStatus?.message || props.option.message;
    if (message) return sourceText(message);
    if (props.option.state === "outdated") return t("provider.status.updateRequired");
    return t(
      props.option.runtimeStatus?.phase === "download-error"
        ? "provider.status.setupFailed"
        : "provider.status.unavailable",
    );
  };
  const pending = () => {
    if (installing()) return t("onboarding.provider.installing");
    if (phase() === "setup") return t("provider.status.checking");
    if (phase() === "connecting")
      return props.browser ? t("onboarding.provider.waiting") : t("provider.status.connecting");
    return undefined;
  };
  const detail = () => {
    switch (phase()) {
      case "connected":
        return props.option.email ?? t("provider.status.connected");
      case "failed":
        return failure();
      case "sign-in":
        return props.onAction ? (props.option.description ?? t("provider.status.notConnected")) : props.reason;
      default:
        return pending();
    }
  };
  const actionLabel = () => {
    if (props.option.state === "outdated" && !props.error) return t("onboarding.provider.update");
    return phase() === "failed" ? t("common.retry") : t("provider.action.signIn");
  };
  const actionShown = () => (phase() === "sign-in" || phase() === "failed") && Boolean(props.onAction);

  return (
    <Bubble
      variant="muted"
      align="start"
      class="setup-provider"
      data-phase={phase()}
      data-provider={props.option.id}
      tabindex="-1"
    >
      <BubbleContent>
        <ProviderLogo class="provider-picker-logo" provider={props.option.id} />
        <div class="setup-provider-text" role="status">
          <span class="provider-picker-name">
            {props.option.name}
            <Show when={phase() === "connected"}>
              <Check class="provider-setup-connected" aria-hidden="true" />
              <span class="sr-only"> {t("provider.status.connected")}</span>
            </Show>
          </span>
          <For each={[detail()]}>
            {(text) => (
              <small
                class="provider-picker-email provider-setup-detail"
                data-pending={phase() !== "failed" && Boolean(pending())}
              >
                <Show when={phase() === "failed"}>
                  <CircleAlert aria-hidden="true" />
                </Show>
                {text}
              </small>
            )}
          </For>
        </div>
        <Switch>
          <Match when={installing()}>
            <SetupProgress option={props.option} />
          </Match>
          <Match when={actionShown()}>
            <Button size="sm" disabled={props.disabled} onClick={() => props.onAction?.()}>
              {actionLabel()}
            </Button>
          </Match>
          <Match when={phase() === "connecting" && props.onCancel}>
            <Button size="sm" variant="ghost" disabled={props.disabled} onClick={() => props.onCancel?.()}>
              {t("common.cancel")}
            </Button>
          </Match>
        </Switch>
      </BubbleContent>
    </Bubble>
  );
}
