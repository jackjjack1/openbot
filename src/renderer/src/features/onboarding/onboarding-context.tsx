import type { AgentModelId, AgentProviderId, AppSetupState } from "@openbot/contracts/ipc";
import { errorReference } from "@openbot/user-errors";
import { createSignal, createStore, onSettled } from "solid-js";
import { type DesktopAnalyticsProperties, desktopAnalytics } from "../../analytics";
import { usePlatform } from "../../platform";
import { createSimpleContext } from "../../simple-context";
import type { FirstRunAnswers, FirstRunDraft } from "./first-run-profile";
import { clearSetupDraft, readFirstChat, saveFirstChat } from "./first-run-storage";
import { firstRunTransition } from "./first-run-transition";
import { onboardingPort } from "./onboarding-port";

export type OnboardingJourney = Pick<DesktopAnalyticsProperties<"onboarding_completed">, "path" | "skipped">;

export type FirstChat = {
  accountId: string;
  serverId: string;
  agentId: string;
  threadId: string | null;
} & (
  | {
      action: "resume" | "resuming";
      historyProvider: AgentProviderId | null;
      draft?: FirstRunDraft | undefined;
      reviewOnly?: boolean | undefined;
    }
  | {
      action: "start";
      answers: FirstRunAnswers;
      specialistIds: string[];
      reviewOnly?: boolean | undefined;
      askNotify?: boolean | undefined;
      after?: string | undefined;
    }
);

interface SetupRead {
  loaded: boolean;
  failed: boolean;
  retrying: boolean;
  reference: string | null;
}

const Setup = createSimpleContext({
  name: "Setup",
  init: () => {
    const platform = usePlatform();
    const firstChatStored = !platform.secondaryWindow && !platform.landingPreview;
    const [setupState, setSetupState] = createSignal<AppSetupState | null>(null);
    const [read, setRead] = createStore<SetupRead>({ loaded: false, failed: false, retrying: false, reference: null });
    const [pendingInviteUrl, setPendingInviteUrl] = createSignal("");
    const [firstChat, showFirstChat] = createSignal<FirstChat | undefined>(
      firstChatStored ? readFirstChat() : undefined,
    );
    const [startingLocalFor, setStartingLocalFor] = createSignal<string>();

    function setFirstChat(target: FirstChat | undefined): void {
      if (firstChatStored) saveFirstChat(target);
      showFirstChat(target);
    }

    async function readSetupState(): Promise<void> {
      try {
        const state = await onboardingPort().getSetupState();
        setSetupState(state);
        setRead((current) => {
          current.loaded = true;
          current.failed = false;
          current.reference = null;
        });
      } catch (error) {
        setRead((current) => {
          current.loaded = true;
          current.failed = true;
          current.reference = errorReference(error);
        });
      }
    }

    onSettled(() => {
      void readSetupState();
      return onboardingPort().onSetupState(setSetupState);
    });

    async function retrySetupRead(): Promise<void> {
      if (read.retrying) return;
      setRead((current) => {
        current.retrying = true;
      });
      await readSetupState();
      setRead((current) => {
        current.retrying = false;
      });
    }

    function setUpAgain(): void {
      setRead((current) => {
        current.failed = false;
        current.reference = null;
      });
    }

    function keptModel(preferredProvider: AgentProviderId): AgentModelId | null {
      const previous = setupState();
      if (!previous || previous.preferredProvider !== preferredProvider) return null;
      return previous.preferredModel ?? null;
    }

    async function saveSetup(
      preferredProvider: AgentProviderId,
      preferredModel?: AgentModelId | null,
      journey: OnboardingJourney = {},
      beforeOpen?: () => void,
    ) {
      const wasCompleted = setupState()?.completed === true;
      const analytics = desktopAnalytics.scope();
      const state = await onboardingPort().saveSetup({
        preferredProvider,
        preferredModel: preferredModel === undefined ? keptModel(preferredProvider) : preferredModel,
      });
      setStartingLocalFor(undefined);
      if (!wasCompleted && state.completed) {
        await firstRunTransition("open", () => {
          beforeOpen?.();
          setSetupState(state);
        });
        analytics.track("onboarding_completed", { preferred_provider: preferredProvider, ...journey });
      } else {
        setSetupState(state);
      }
      if (state.completed) clearSetupDraft();
    }

    async function previewInvite(input: { inviteUrl: string }) {
      return onboardingPort().servers.previewInvite(input);
    }

    return {
      setupState,
      setupLoaded: () => read.loaded,
      setupReadFailed: () => read.failed,
      setupReadRetrying: () => read.retrying,
      setupReadReference: () => read.reference,
      retrySetupRead,
      setUpAgain,
      pendingInviteUrl,
      setPendingInviteUrl,
      firstChat,
      setFirstChat,
      startingLocalFor,
      setStartingLocalFor,
      saveSetup,
      previewInvite,
    };
  },
});

export const SetupProvider = Setup.provider;
export const useSetup = Setup.use;
