import type { AppLogoVariant } from "@openbot/brand";
import {
  type AgentModelId,
  type AgentProviderId,
  type AppSetupState,
  customProviderOfModel,
  isCustomProviderHarness,
  LOCAL_SERVER_ID,
} from "@openbot/contracts/ipc";
import { appLanguageOption } from "@openbot/i18n/languages";
import { Button, ChevronLeft, ErrorReference } from "@openbot/ui";
import type { MobileConnectActions } from "@openbot/ui/features/settings/stores/mobile-connect-store";
import { useText } from "@openbot/ui/text";
import { createEffect, createMemo, createSignal, createStore, createUniqueId, onFlush, Show, untrack } from "solid-js";
import { desktopAnalytics } from "../../analytics";
import { AnalyticsConsentRow, ConsentNotice } from "./AnalyticsConsent";
import { FirstRunChat } from "./FirstRunChat";
import { FirstRunExistingServers, type FirstRunServer, FirstRunTeam } from "./FirstRunExistingServers";
import { FirstRunLaunch } from "./FirstRunLaunch";
import type { FirstRunAnswers, FirstRunChatStep, FirstRunDraft, FirstRunPlan } from "./first-run-profile";
import { firstRunTransition } from "./first-run-transition";
import { LanguageStep } from "./LanguageStep";
import { createOnboardingTeam, onboardingSessionSeed } from "./onboarding-avatars";
import type { OnboardingJourney } from "./onboarding-context";
import { onboardingPort } from "./onboarding-port";
import { FREE_PROVIDER } from "./onboarding-provider-rows";
import {
  createSetupProviders,
  SetupProviderDialogs,
  SetupProviderPicker,
  type SetupProviderProps,
} from "./SetupProviderPicker";
import { SetupProviderStatus, setupProviderPhase } from "./SetupProviderStatus";
import { createSetupNext } from "./setup-next";

export interface FirstRunFlowProps extends SetupProviderProps {
  state: AppSetupState;
  initialName?: string;
  emailAvailable?: boolean;
  crmAvailable: boolean;
  routinesAvailable: boolean;
  saveStatus?: string | undefined;
  onSave: (
    provider: AgentProviderId,
    model: AgentModelId | null,
    journey: OnboardingJourney,
    answers?: FirstRunAnswers,
  ) => Promise<void>;
  onAnalyticsChoice: (enabled: boolean, chosen: boolean) => void;
  onProviderStepShown?: () => void;
  logoVariant?: AppLogoVariant;
  existingServers?: readonly FirstRunServer[];
  startedHere?: boolean;
  onOpenServer?: (serverId: string, provider: AgentProviderId) => Promise<boolean>;
  onStartNew?: () => Promise<void>;
  mobileConnect: MobileConnectActions;
  draft?: FirstRunDraft | undefined;
  onDraft?: (draft: FirstRunDraft) => void;
}

const TEAM_SIZE = 7;
const TERMS_URL = "https://openbot.run/terms";
const PRIVACY_URL = "https://openbot.run/privacy";
const CHAT_ANALYTICS_STEPS = {
  plan: "choose",
  connect: "plan",
  work: "work",
  name: "name",
  topic: "weekly",
  phone: "phone",
  agents: "agents",
} as const satisfies Record<FirstRunChatStep, string>;

type FirstRunPath = "free" | "plan" | null;

interface FirstRunState {
  chatStep: FirstRunChatStep;
  path: FirstRunPath;
  picked: AgentProviderId | null;
  started: boolean;
  saving: boolean;
  finishWhenReady: boolean;
  skipped: boolean;
  analytics: boolean;
  analyticsTouched: boolean;
  startNew: boolean;
  openingServer: string | null;
}

interface PlanBeforeSkip {
  picked: AgentProviderId | null;
  provider: AgentProviderId | null;
  custom: boolean;
}

export function FirstRunFlow(props: FirstRunFlowProps) {
  const { t, locale, errorMessage } = useText();
  const [changingLanguage, setChangingLanguage] = createSignal(false);
  let answers: FirstRunAnswers | undefined;
  let planBeforeSkip: PlanBeforeSkip | undefined;
  let draft = untrack(() => props.draft);
  const latestDraft = () => draft;
  const [skipFailure, setSkipFailure] = createSignal<{ message: string; reference: string | null }>();
  const [state, setState] = createStore<FirstRunState>({
    chatStep: "plan",
    path: null,
    picked: null,
    started: false,
    saving: false,
    finishWhenReady: false,
    skipped: false,
    analytics: false,
    analyticsTouched: false,
    startNew: untrack(() => props.startedHere === true),
    openingServer: null,
  });
  void onboardingPort()
    .getAnalyticsDefault()
    .catch(() => ({ enabled: false }))
    .then(({ enabled }) =>
      setState((current) => {
        if (current.analyticsTouched) return;
        current.analytics = enabled;
      }),
    );
  const providers = createSetupProviders(props, undefined, { includeFree: () => state.path !== "plan" });
  const next = createSetupNext(providers, { announce: () => !state.picked });
  const connectReasonId = createUniqueId();
  const team = createOnboardingTeam(onboardingSessionSeed(), TEAM_SIZE);
  let freeDownloadRequested = false;
  let freeStartRequested = false;
  let autoSignIn: AgentProviderId | null = null;
  let pickedDownloadRequested: AgentProviderId | null = null;

  const option = (provider: AgentProviderId | null) =>
    providers.options().find((candidate) => candidate.id === provider);

  createEffect(
    () => state.chatStep === "connect",
    (shown) => {
      if (shown) untrack(() => props.onProviderStepShown?.());
    },
  );

  createEffect(
    () => {
      const free = option(FREE_PROVIDER);
      return free?.state === "not-installed" && free.runtimeStatus?.phase === "not-downloaded";
    },
    (missing) => {
      if (!missing || freeDownloadRequested) return;
      freeDownloadRequested = true;
      untrack(() => void Promise.resolve(props.onDownloadProvider?.(FREE_PROVIDER)).catch(() => undefined));
    },
  );

  createEffect(
    () => {
      const free = state.path === "free" ? option(FREE_PROVIDER) : undefined;
      return Boolean(
        free &&
          !props.refreshingProviders &&
          (free.runtimeStatus?.phase ?? "ready") === "ready" &&
          free.state !== "available" &&
          free.connectionState !== "connecting",
      );
    },
    (startable) => {
      if (!startable || freeStartRequested) return;
      freeStartRequested = true;
      untrack(() => void providers.connectProvider(FREE_PROVIDER).then(stopWaitUnlessSent));
    },
  );

  createEffect(
    () => ({
      waiting: state.finishWhenReady,
      ready: providers.selectedProviderConnected(),
      failed:
        option(providers.selectedProvider())?.runtimeStatus?.phase === "download-error" ||
        option(providers.selectedProvider())?.state === "error",
    }),
    ({ waiting, ready, failed }, previous) => {
      if (!waiting) return;
      if (ready) untrack(() => void finish());
      else if (failed && previous?.waiting && !previous.failed) untrack(failWait);
    },
  );

  createEffect(
    () => {
      if (state.chatStep !== "connect" || !state.picked || props.refreshingProviders) return null;
      const picked = option(state.picked);
      return picked && setupProviderPhase(picked, "") === "sign-in" && next.selectedAction() ? picked.id : null;
    },
    (provider) => {
      if (!provider || provider !== autoSignIn) return;
      autoSignIn = null;
      untrack(() => next.selectedAction()?.());
    },
  );

  createEffect(
    () => {
      const picked = state.chatStep === "connect" ? state.picked : null;
      return picked && option(picked)?.runtimeStatus?.phase === "not-downloaded" ? picked : null;
    },
    (provider) => {
      if (!provider || provider === pickedDownloadRequested) return;
      untrack(() => prepareProvider(provider));
    },
  );

  const existingShown = () => !state.startNew && !state.started && (props.existingServers?.length ?? 0) > 0;
  const shownStep = () => {
    if (existingShown()) return "existing";
    return CHAT_ANALYTICS_STEPS[state.chatStep];
  };

  function trackStep(
    action: "viewed" | "next" | "back" | "skipped",
    path: FirstRunPath | "existing" = state.path,
  ): void {
    desktopAnalytics.track("onboarding_step", { step: shownStep(), action, ...(path ? { path } : {}) });
  }
  createEffect(shownStep, () => {
    untrack(() => trackStep("viewed"));
  });

  function chooseFree(fromPlan: boolean, continued = false): void {
    if (!continued) trackStep(fromPlan ? "skipped" : "next", "free");
    providers.chooseProvider(FREE_PROVIDER);
    setState((current) => {
      current.started = true;
      current.path = "free";
      current.skipped = fromPlan;
    });
  }

  function choosePlan(choice: FirstRunPlan, continued: boolean): void {
    if (!continued) props.onAnalyticsChoice(state.analytics, state.analyticsTouched);
    clearErrors();
    planBeforeSkip = undefined;
    if (choice === "free") {
      chooseFree(state.path === "plan", continued);
      retryFree();
      return;
    }
    if (!continued) trackStep("next", "plan");
    setState((current) => {
      current.started = true;
      current.path = "plan";
      current.skipped = false;
    });
    const named = choice !== "other" && option(choice) ? choice : null;
    autoSignIn = continued ? null : named;
    setState((current) => {
      current.picked = named;
    });
    if (named) {
      providers.chooseProvider(named);
      prepareProvider(named);
    } else providers.clearChoice();
  }

  function prepareProvider(provider: AgentProviderId): void {
    const phase = option(provider)?.runtimeStatus?.phase;
    if (phase !== "not-downloaded" && phase !== "download-error") return;
    pickedDownloadRequested = provider;
    void providers.downloadProvider(provider);
  }

  function retryPicked(provider: AgentProviderId): void {
    providers.clearErrors();
    const phase = option(provider)?.runtimeStatus?.phase;
    if (phase === "not-downloaded" || phase === "download-error") {
      autoSignIn = provider;
      prepareProvider(provider);
      return;
    }
    next.selectedAction()?.();
  }

  function showAllProviders(): void {
    autoSignIn = null;
    providers.clearErrors();
    setState((current) => {
      current.picked = null;
    });
  }

  function finishChat(profile?: FirstRunAnswers): void {
    if (busy()) return;
    answers = profile;
    if (!profile && state.chatStep === "plan") props.onAnalyticsChoice(state.analytics, state.analyticsTouched);
    trackStep(profile ? "next" : "skipped");
    if (!profile && state.path !== "free" && !providers.selectedProviderConnected()) {
      planBeforeSkip =
        state.path === "plan"
          ? { picked: state.picked, provider: providers.selectedProvider(), custom: providers.customSelected() }
          : undefined;
      chooseFree(state.path === "plan");
      onFlush(openWhenReady);
      return;
    }
    openWhenReady();
  }

  function openWhenReady(): void {
    if (busy()) return;
    clearErrors();
    if (providers.selectedProviderConnected()) {
      void finish();
      return;
    }
    if (state.path !== "free") {
      providers.setError(next.blockedReason());
      return;
    }
    retryFree();
    setState((current) => {
      current.finishWhenReady = true;
    });
  }

  function retryFree(): void {
    const free = option(FREE_PROVIDER);
    const phase = free?.runtimeStatus?.phase;
    if (phase === "not-downloaded" || phase === "download-error") {
      freeDownloadRequested = true;
      void providers.downloadProvider(FREE_PROVIDER).then(stopWaitUnlessSent);
      return;
    }
    if (free?.state === "error") {
      freeStartRequested = true;
      void providers.connectProvider(FREE_PROVIDER).then(stopWaitUnlessSent);
    }
  }

  function stopWaitUnlessSent(sent: boolean): void {
    if (sent) return;
    if (state.path === "free") failWait();
    else providers.clearErrors();
  }

  function stopWaiting(): void {
    setState((current) => {
      current.finishWhenReady = false;
    });
    returnToPlan();
  }

  function failWait(): void {
    const failure = { message: providers.error() || next.blockedReason(), reference: providers.errorReference() };
    const planReturned = planBeforeSkip !== undefined;
    stopWaiting();
    if (!planReturned) return;
    providers.clearErrors();
    setSkipFailure(failure);
  }

  function returnToPlan(): void {
    const plan = planBeforeSkip;
    if (!plan) return;
    planBeforeSkip = undefined;
    if (plan.custom && isCustomProviderHarness(plan.provider)) providers.selectCustomProvider(plan.provider);
    else if (plan.provider) providers.chooseProvider(plan.provider);
    else providers.clearChoice();
    setState((current) => {
      current.path = "plan";
      current.picked = plan.picked;
      current.skipped = false;
    });
  }

  function clearErrors(): void {
    setSkipFailure(undefined);
    providers.clearErrors();
  }

  async function openServer(server: FirstRunServer): Promise<void> {
    if (state.openingServer !== null || !props.onOpenServer) return;
    props.onAnalyticsChoice(state.analytics, state.analyticsTouched);
    trackStep("next", "existing");
    setState((current) => {
      current.openingServer = server.id;
    });
    providers.setError("");
    const failed = t("onboarding.existing.openFailed", { name: server.name });
    try {
      if (await props.onOpenServer(server.id, FREE_PROVIDER)) return;
      providers.setError(failed);
    } catch (cause) {
      providers.setError(errorMessage(cause, failed), cause);
    }
    setState((current) => {
      current.openingServer = null;
    });
  }

  async function startNew(): Promise<void> {
    if (state.openingServer !== null) return;
    trackStep("skipped");
    providers.clearErrors();
    setState((current) => {
      current.openingServer = LOCAL_SERVER_ID;
    });
    try {
      await props.onStartNew?.();
    } catch (cause) {
      providers.setError(errorMessage(cause, t("onboarding.error.finish")), cause);
      setState((current) => {
        current.openingServer = null;
      });
      return;
    }
    void firstRunTransition("step", () => {
      setState((current) => {
        current.startNew = true;
        current.openingServer = null;
      });
    });
  }

  function leaveChat(): void {
    if (!props.existingServers?.length) {
      setChangingLanguage(true);
      return;
    }
    clearErrors();
    void firstRunTransition("step", () => {
      setState((current) => {
        current.startNew = false;
        current.started = false;
        current.path = null;
        current.picked = null;
      });
    });
  }

  async function finish(): Promise<void> {
    const provider = providers.selectedProvider();
    if (!provider || !providers.selectedProviderConnected() || state.saving) return;
    if (state.path === "free" && (provider !== FREE_PROVIDER || providers.customSelected())) {
      providers.setError(t("onboarding.error.free"));
      setState((current) => {
        current.finishWhenReady = false;
      });
      return;
    }
    setState((current) => {
      current.saving = true;
      current.finishWhenReady = false;
    });
    providers.setError("");
    try {
      await props.onSave(
        provider,
        providers.customSelected() ? providers.customModel() : null,
        {
          ...(state.path ? { path: state.path } : {}),
          skipped: state.skipped || !answers,
        },
        answers,
      );
    } catch (cause) {
      providers.setError(errorMessage(cause, t("onboarding.error.finish")), cause);
      setState((current) => {
        current.saving = false;
      });
      onFlush(failWait);
    }
  }

  const busy = () => state.saving || state.finishWhenReady;
  const [launchShown, setLaunchShown] = createSignal(false);
  createEffect(busy, (waiting) => {
    if (waiting === untrack(launchShown)) return;
    void firstRunTransition("open", () => {
      setLaunchShown(untrack(busy));
    });
  });
  const chatBusy = () => busy() || launchShown();
  const customName = () =>
    providers.customSelected()
      ? customProviderOfModel(providers.customModel(), props.customProviders ?? [])?.name
      : undefined;
  const emailAvailable = () => props.emailAvailable ?? true;
  const historyProvider = () =>
    state.path === "plan" && !providers.customSelected() ? providers.selectedProvider() : null;
  const freeStatus = () => (state.path === "free" ? option(FREE_PROVIDER)?.runtimeStatus : undefined);
  const logoVariant = () => props.logoVariant ?? "production";
  const freeDownloading = () => freeStatus()?.phase === "downloading";
  const freeProgress = () => freeStatus()?.progress ?? null;
  const connectLabel = () => {
    const phase = option(providers.selectedProvider())?.runtimeStatus?.phase;
    return phase === "not-downloaded" || phase === "download-error"
      ? t("common.download")
      : t("onboarding.action.connect");
  };
  const pickedOption = createMemo(() => (state.picked ? option(state.picked) : undefined));
  const pickedBrowser = () => {
    const picked = state.picked;
    return picked ? props.connection?.connectKind(picked) === "browser" : false;
  };
  const pickedAction = () => {
    const picked = pickedOption();
    if (!picked) return undefined;
    if (setupProviderPhase(picked, providers.error()) !== "failed") return next.selectedAction();
    const update = props.onUpdateProvider;
    if (picked.state === "outdated" && !providers.error() && update) return () => updatePicked(picked, update);
    return () => retryPicked(picked.id);
  };

  function updatePicked(
    picked: { id: AgentProviderId; name: string },
    update: (provider: AgentProviderId) => void | Promise<void>,
  ): void {
    providers.clearErrors();
    autoSignIn = picked.id;
    void Promise.resolve(update(picked.id)).catch((cause: unknown) => {
      providers.setError(errorMessage(cause, t("onboarding.error.connect", { provider: picked.name })), cause);
    });
  }
  const cancelPicked = () => {
    const picked = state.picked;
    const cancel = props.onCancelProviderSignIn;
    if (!picked || !cancel) return undefined;
    return () =>
      void Promise.resolve(cancel(picked)).catch((cause: unknown) => {
        providers.setError(
          errorMessage(cause, t("onboarding.error.connect", { provider: option(picked)?.name ?? picked })),
          cause,
        );
      });
  };
  const setupError = () => {
    const failure = skipFailure();
    if (failure) return failure.message;
    if (state.chatStep === "connect" && state.picked) return "";
    if (providers.error()) return providers.error();
    if (state.chatStep === "connect") return "";
    if (freeStatus()?.phase === "download-error" || next.selectedOption()?.state === "error")
      return next.blockedReason();
    return "";
  };
  const setupReference = () => skipFailure()?.reference ?? providers.errorReference();
  const waitCancellable = () => state.finishWhenReady && !state.saving;
  const connectDescription = () => (next.blockedReason() ? connectReasonId : undefined);
  const openTerms = () => void onboardingPort().openUrl(TERMS_URL);
  const openPrivacy = () => void onboardingPort().openUrl(PRIVACY_URL);
  const chatShown = () => !existingShown();
  const chatHidden = () => changingLanguage() || launchShown();
  const screenShown = () => !changingLanguage() && (existingShown() || launchShown());

  const existingError = () => (
    <Show when={providers.error()}>
      <p class="onboarding-error" role="alert">
        {providers.error()}
        <ErrorReference reference={providers.errorReference()} />
      </p>
    </Show>
  );

  const fullCard = () => (
    <div class="setup-connect-card" tabindex="-1">
      <SetupProviderPicker
        providers={providers}
        ariaLabel={t("onboarding.provider.defaultLabel")}
        label={t("onboarding.provider.label")}
        hint={t("onboarding.provider.hintChange")}
        disabled={busy()}
        menuMount={undefined}
      />
      <Show when={next.selectedOption()}>
        <div class="setup-actions">
          <Button aria-describedby={connectDescription()} disabled={busy()} onClick={next.connectSelected}>
            {connectLabel()}
          </Button>
        </div>
        <Show when={next.blockedReason()}>
          {(reason) => (
            <p class="onboarding-next-reason" id={connectReasonId}>
              {reason()}
            </p>
          )}
        </Show>
      </Show>
    </div>
  );

  return (
    <>
      <Show when={changingLanguage()}>
        <LanguageStep variant={logoVariant()} reopened onDone={() => setChangingLanguage(false)} />
      </Show>
      <Show when={chatShown()}>
        <FirstRunChat
          initialName={untrack(() => props.initialName ?? "")}
          historyProvider={historyProvider()}
          mobileConnect={props.mobileConnect}
          emailAvailable={emailAvailable()}
          crmAvailable={props.crmAvailable}
          routinesAvailable={props.routinesAvailable}
          busy={chatBusy()}
          hidden={chatHidden()}
          error={setupError()}
          reference={setupReference()}
          onClearError={clearErrors}
          draft={latestDraft()}
          onDraft={(next) => {
            draft = next;
            props.onDraft?.(next);
          }}
          onStep={(step) =>
            setState((current) => {
              current.chatStep = step;
            })
          }
          onBack={leaveChat}
          onFinish={finishChat}
          plan={{
            get connected() {
              return state.path === "plan" && providers.selectedProviderConnected();
            },
            get provider() {
              return customName() ?? option(providers.selectedProvider())?.name ?? "";
            },
            get choosing() {
              return state.picked === null;
            },
            get downloading() {
              return freeDownloading();
            },
            get progress() {
              return freeProgress();
            },
            onChoose: choosePlan,
            consent: () => (
              <>
                <AnalyticsConsentRow
                  compact
                  checked={state.analytics}
                  disabled={busy()}
                  agents={team.slice(2, 5)}
                  onChange={(enabled) =>
                    setState((current) => {
                      current.analytics = enabled;
                      current.analyticsTouched = true;
                    })
                  }
                />
                <ConsentNotice onOpenTerms={openTerms} onOpenPrivacy={openPrivacy} />
              </>
            ),
            actions: () => (
              <Show when={state.picked}>
                <Button variant="ghost" disabled={busy()} onClick={showAllProviders}>
                  {t("onboarding.provider.more")}
                </Button>
              </Show>
            ),
            card: () => (
              <Show when={pickedOption()} fallback={fullCard()}>
                {(picked) => (
                  <SetupProviderStatus
                    option={picked()}
                    error={providers.error()}
                    reason={next.blockedReason()}
                    browser={pickedBrowser()}
                    disabled={busy()}
                    onAction={pickedAction()}
                    onCancel={cancelPicked()}
                  />
                )}
              </Show>
            ),
          }}
        />
      </Show>
      <Show when={pickedOption()}>
        <SetupProviderDialogs providers={providers} />
      </Show>
      <Show when={screenShown()}>
        <main class="onboarding-screen first-run-screen" data-step={shownStep()}>
          <Show
            when={!launchShown()}
            fallback={
              <FirstRunLaunch
                team={team}
                variant={logoVariant()}
                downloading={freeDownloading()}
                saveStatus={props.saveStatus}
                progress={freeProgress()}
                cancellable={waitCancellable()}
                onCancel={stopWaiting}
              />
            }
          >
            <Show when={existingShown()}>
              <Button class="setup-language" variant="ghost" size="sm" onClick={() => setChangingLanguage(true)}>
                <ChevronLeft /> {appLanguageOption(locale()).label}
              </Button>
            </Show>
            <div class="onboarding-shell">
              <div class="onboarding-step" data-step={shownStep()}>
                <Show when={existingShown()}>
                  <section class="first-run-choice" aria-labelledby="onboarding-title">
                    <FirstRunTeam team={team} />
                    <FirstRunExistingServers
                      servers={props.existingServers ?? []}
                      opening={state.openingServer}
                      disabled={busy()}
                      error={existingError()}
                      onOpen={(server) => void openServer(server)}
                      onStartNew={() => void startNew()}
                      onOpenTerms={openTerms}
                      onOpenPrivacy={openPrivacy}
                    />
                  </section>
                </Show>
              </div>
            </div>
          </Show>
        </main>
      </Show>
    </>
  );
}
