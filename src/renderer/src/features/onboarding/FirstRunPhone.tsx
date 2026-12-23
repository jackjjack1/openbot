import { AppLogo, PlatformLogo } from "@openbot/brand";
import {
  ArrowRight,
  ArrowUpRight,
  Bubble,
  BubbleContent,
  Button,
  Clock3,
  CopyButton,
  LabelTooltip,
  LabelTooltipTrigger,
  StableLabel,
} from "@openbot/ui";
import {
  MobileInstallCode,
  MobileSignInCode,
  mobileStoreApp,
} from "@openbot/ui/features/settings/MobileConnectDialogs";
import {
  createSettingsMobileConnectStore,
  type MobileConnectActions,
} from "@openbot/ui/features/settings/stores/mobile-connect-store";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import type { PhonePlatform } from "./first-run-profile";
import { onboardingPort } from "./onboarding-port";

export function createFirstRunPhone(actions: () => MobileConnectActions, onConnected: (name: string) => void) {
  const [signingIn, setSigningIn] = createSignal(false);
  const [pollDevices, setPollDevices] = createSignal(false);
  const store = createSettingsMobileConnectStore(
    {
      get open() {
        return pollDevices();
      },
      get onListMobileConnectedDevices() {
        return actions().onListMobileConnectedDevices;
      },
      onCancelMobileConnect: () => actions().onCancelMobileConnect(),
      async onCreateMobileConnect() {
        if (!signingIn()) return null;
        const current = actions();
        const ticket = await current.onCreateMobileConnect();
        if (signingIn()) return ticket;
        await current.onCancelMobileConnect();
        return null;
      },
    },
    () => true,
  );
  const pending = () => store.state.connect.busy || store.state.connect.cancelling;
  function start() {
    if (pending() || signingIn()) return;
    setSigningIn(true);
    void store.createTicket().then(() => {
      if (signingIn()) setPollDevices(true);
    });
  }
  function stopPolling() {
    setSigningIn(false);
    setPollDevices(false);
  }
  function close() {
    if (!signingIn()) return;
    stopPolling();
    if (store.ticketActive()) void store.cancelTicket();
  }
  onSettled(() => close);
  createEffect(
    () => signingIn() && store.state.connect.session?.successDeviceName,
    (name) => {
      if (!name) return;
      stopPolling();
      onConnected(name);
    },
  );
  return { signingIn, start, close, pending, store };
}

export function FirstRunPhone(props: {
  platform: PhonePlatform;
  phone: ReturnType<typeof createFirstRunPhone>;
  onLater: () => void;
}) {
  const { t } = useText();
  const app = () => mobileStoreApp(props.platform);
  const storeName = () =>
    props.platform === "ios" ? t("onboarding.chat.phone.appStore") : t("onboarding.chat.phone.googlePlay");
  const step = () => (props.phone.signingIn() ? 1 : 0);
  const titles = () => [
    t("onboarding.chat.phone.install", { platform: t(app().label) }),
    t("settings.mobileConnect.signIn.title"),
  ];
  const instructions = () => [t("onboarding.chat.phone.scan"), t("onboarding.chat.phone.signIn")];
  const copyLabel = () => t("settings.mobileConnect.app.copyLink");
  return (
    <div class="setup-phone">
      <Bubble variant="muted" align="start">
        <BubbleContent>
          <div class="setup-phone-details">
            <div class="setup-phone-header">
              <AppLogo variant="production" animation="blink" class="setup-phone-logo" />
              <h2 class="setup-phone-title" tabindex="-1">
                <StableLabel labels={titles()} active={step()} />
              </h2>
            </div>
            <p>
              <StableLabel labels={instructions()} active={step()} />
            </p>
            <Show
              when={props.phone.signingIn()}
              fallback={
                <div class="setup-phone-links">
                  <Button variant="secondary" onClick={() => void onboardingPort().openUrl(app().url)}>
                    <PlatformLogo platform={props.platform} class="setup-phone-platform" />
                    {storeName()}
                    <ArrowUpRight aria-hidden="true" />
                  </Button>
                  <LabelTooltip content={copyLabel()}>
                    <LabelTooltipTrigger
                      as={CopyButton}
                      iconOnly
                      variant="secondary"
                      size="icon-lg"
                      value={app().url}
                      label={copyLabel()}
                      copiedLabel={t("settings.mobileConnect.app.linkCopied")}
                    />
                  </LabelTooltip>
                </div>
              }
            >
              <div class="setup-phone-timer">
                <Show when={props.phone.store.ticketActive()}>
                  <Clock3 aria-hidden="true" />
                  {t("settings.mobileConnect.devices.via.code")}
                  <span role="timer" dir="ltr">
                    {props.phone.store.expiryLabel()}
                  </span>
                </Show>
              </div>
            </Show>
          </div>
          <Show when={props.phone.signingIn()} fallback={<MobileInstallCode app={app()} />}>
            <MobileSignInCode store={props.phone.store} />
          </Show>
        </BubbleContent>
      </Bubble>
      <div class="setup-actions">
        <Button
          variant="ghost"
          onClick={() => {
            props.phone.close();
            props.onLater();
          }}
        >
          {t("onboarding.chat.phone.no")}
        </Button>
        <Show when={!props.phone.signingIn()}>
          <Button class="setup-continue" disabled={props.phone.pending()} onClick={props.phone.start}>
            {t("settings.mobileConnect.add.continue")} <ArrowRight />
          </Button>
        </Show>
      </div>
    </div>
  );
}
