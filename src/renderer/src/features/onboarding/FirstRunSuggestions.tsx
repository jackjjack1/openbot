import {
  type AgentPromptQuestion,
  type AgentProviderId,
  SETUP_HISTORY_PROVIDERS,
  type SetupHistoryProvider,
  type SetupHistorySummary,
} from "@openbot/contracts/ipc";
import { isOneOf } from "@openbot/contracts/runtime-values";
import { avatarHeadColor } from "@openbot/ui/bloub-avatar";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { useText } from "@openbot/ui/text";
import { createEffect, createMemo, createStore, onCleanup } from "solid-js";
import { firstRunQuestion, type OnboardingFocus } from "./first-run-profile";
import { type SpecialistRole, suggestedSpecialists } from "./first-run-specialists";
import { onboardingPort } from "./onboarding-port";

const sourceNames = { claude: "Claude Code", codex: "Codex", antigravity: "Gemini" } as const;

interface SuggestionState {
  summary: SetupHistorySummary | null | undefined;
  choices: SpecialistRole[];
}

export function createFirstRunSuggestions(
  providerId: () => AgentProviderId | null,
  focuses: () => readonly OnboardingFocus[],
  visible: () => boolean,
) {
  const { t, format } = useText();
  const provider = createMemo(() => {
    const id = providerId();
    return isOneOf(SETUP_HISTORY_PROVIDERS, id) ? id : undefined;
  });
  const [state, setState] = createStore<SuggestionState>({
    summary: undefined,
    choices: [],
  });
  const source = () => {
    const id = provider();
    return id ? sourceNames[id] : "";
  };
  const candidates = createMemo(() => suggestedSpecialists(state.summary ?? null, focuses(), t, format));
  const selected = createMemo(() => candidates().filter((item) => state.choices.includes(item.role)));
  const crew = createMemo(() => candidates().map(({ specialist }) => specialist));
  const joined = (seed: string) => selected().some((item) => item.specialist.avatarSeed === seed);
  const title = () => t("onboarding.history.question");
  const detail = () => {
    if (state.summary === undefined) return t("onboarding.history.goal");
    if (state.summary === null) return t("onboarding.history.failed");
    if (!state.summary.requests) return t("onboarding.history.goal");
    const shown = candidates();
    if (!shown.some((item) => item.count)) return t("onboarding.history.empty", { provider: source() });
    if (shown.some((item) => !item.count)) return t("onboarding.history.mixed", { provider: source() });
    return t("onboarding.history.found", { provider: source() });
  };
  const questions = createMemo((): AgentPromptQuestion[] =>
    firstRunQuestion("agents", title(), candidates(), { multiSelect: true, detail: detail() }),
  );
  let revision = 0;
  function discardPendingResult() {
    revision++;
  }
  onCleanup(discardPendingResult);
  createEffect(visible, (shown) => {
    if (shown) discardPendingResult();
  });

  createEffect(provider, (id) => {
    void load(id);
  });

  async function load(id: SetupHistoryProvider | undefined) {
    const request = ++revision;
    setState((draft) => {
      draft.summary = undefined;
      draft.choices = [];
    });
    if (!id) return;
    const result = await onboardingPort()
      .analyzeSetupHistory(id)
      .catch(() => null);
    if (request !== revision) return;
    setState((draft) => {
      draft.summary = result;
    });
  }

  function choose(labels: readonly string[]) {
    discardPendingResult();
    const choices = candidates()
      .filter((item) => labels.includes(item.label))
      .map((item) => item.role);
    setState((draft) => {
      draft.choices = choices;
    });
  }

  const find = (label: string) => candidates().find((item) => item.label === label);
  const icon = (label: string) => {
    const item = find(label)?.specialist;
    if (!item) return;
    return (
      <>
        <span
          class="setup-suggestion-glow"
          style={{ "--agent-color": avatarHeadColor(item.avatarSeed, item.avatarHue) }}
        />
        <AgentAvatar class="setup-suggestion-avatar" seed={item.avatarSeed} hue={item.avatarHue} />
      </>
    );
  };
  const hint = (label: string) => {
    const count = find(label)?.count;
    return count && state.summary
      ? t("onboarding.history.evidence", {
          provider: source(),
          matches: format.number(count),
          total: format.number(state.summary.requests),
        })
      : undefined;
  };

  return {
    retry: () => load(provider()),
    selected,
    crew,
    joined,
    questions,
    choose,
    icon,
    hint,
    failed: () => state.summary === null,
  };
}
