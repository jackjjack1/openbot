import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { AGENT_INSTRUCTIONS_CAPABILITY } from "@openbot/contracts/team-protocol/agent-instructions-v1";
import { CRM_CAPABILITY } from "@openbot/contracts/team-protocol/crm-v1";
import { PAGE_RAIL_PINNABLE_PAGES, type PageRailPinnablePage } from "@openbot/ui/features/window/PageRail";
import { useText } from "@openbot/ui/text";
import { errorReference } from "@openbot/user-errors";
import { createSignal, untrack } from "solid-js";
import { useLayout } from "../../layout";
import { useNavigation } from "../../navigation";
import { createScopeGuard } from "../../scope-lifetime";
import { useAuth } from "../account/account-context";
import { useAgents } from "../agents/agents-context";
import { serverHasEmail } from "../email/email-access";
import { serverCanAdminister, serverRoleCanAdminister } from "../servers/server-capabilities";
import { useServerSelection } from "../servers/server-selection";
import { useServers } from "../servers/servers-context";
import { useSidebar } from "../sidebar/sidebar-context";
import { useUsage } from "../usage/usage-context";
import { FirstRunChat } from "./FirstRunChat";
import { FirstRunFlow, type FirstRunFlowProps } from "./FirstRunFlow";
import { createFirstRunAgents } from "./first-run-agents";
import { type FirstRunAnswers, type FirstRunDraft, goalFocuses, isSetupStarted } from "./first-run-profile";
import { readFirstChat, readSetupDraft, saveFirstChat, saveSetupDraft } from "./first-run-storage";
import { type FirstChat, useSetup } from "./onboarding-context";

interface WorkspaceFirstRunProps
  extends Omit<
    FirstRunFlowProps,
    | "onSave"
    | "emailAvailable"
    | "crmAvailable"
    | "routinesAvailable"
    | "saveStatus"
    | "onStartNew"
    | "mobileConnect"
    | "startedHere"
    | "draft"
    | "onDraft"
  > {
  accountId: string;
  resume: Extract<FirstChat, { action: "resume" | "resuming" }> | undefined;
}

function savedResumeDraft(target: NonNullable<WorkspaceFirstRunProps["resume"]>): FirstRunDraft | undefined {
  const saved = readFirstChat();
  return saved?.action === "resume" &&
    saved.accountId === target.accountId &&
    saved.serverId === target.serverId &&
    saved.agentId === target.agentId
    ? saved.draft
    : target.draft;
}

export function WorkspaceFirstRun(props: WorkspaceFirstRunProps) {
  const { t, errorMessage } = useText();
  const setup = useSetup();
  const auth = useAuth();
  const agents = useAgents();
  const sidebar = useSidebar();
  const navigation = useNavigation();
  const layout = useLayout();
  const usage = useUsage();
  const { activeServer, activeServerId, currentServerSelection } = useServers();
  const { selectServer } = useServerSelection();
  const serverId = untrack(activeServerId);
  const mobileConnect = {
    onCreateMobileConnect: auth.createMobileConnect,
    onCancelMobileConnect: auth.cancelMobileConnect,
    onListMobileConnectedDevices: () => auth.listMobileConnectedDevices(serverId),
  };
  const scopeIsCurrent = createScopeGuard();
  const emailAvailable = () => serverHasEmail(activeServer()) && usage.emailEnabled() === true;
  const crmAvailable = () => serverCanAdminister(activeServer(), CRM_CAPABILITY) && usage.crmEnabled() === true;
  const routinesAvailable = () => serverRoleCanAdminister(activeServer());
  const [saveStatus, setSaveStatus] = createSignal<string>();
  const resume = untrack(() => props.resume);
  let draft = untrack(() => (resume ? savedResumeDraft(resume) : readSetupDraft(props.accountId, serverId)));
  const configure = createFirstRunAgents(serverId, {
    resumeId: resume?.agentId,
    instructionsAllowed: () => serverCanAdminister(activeServer(), AGENT_INSTRUCTIONS_CAPABILITY),
  });
  const initialName = () => props.initialName?.trim().slice(0, INPUT_LIMITS.agentName) ?? "";
  const startedHere = untrack(
    () => isSetupStarted(draft) || (serverId === LOCAL_SERVER_ID && setup.startingLocalFor() === props.accountId),
  );

  async function startNew() {
    if (serverId === LOCAL_SERVER_ID) return;
    setup.setStartingLocalFor(props.accountId);
    try {
      if (!(await selectServer(LOCAL_SERVER_ID, false))) throw new Error(t("onboarding.error.finish"));
    } catch (error) {
      setup.setStartingLocalFor(undefined);
      throw error;
    }
  }

  const finish: FirstRunFlowProps["onSave"] = async (provider, model, journey, answers) => {
    setSaveStatus(t("onboarding.launch.agents"));
    const selected = currentServerSelection();
    if (!resume) await sidebar.syncActiveServerPins();
    if (!scopeIsCurrent()) return;
    if (!selected()) throw new Error(t("onboarding.error.finish"));
    const result = await configure({ provider, model }, answers);
    if (!result || !scopeIsCurrent()) return;
    if (!selected()) throw new Error(t("onboarding.error.finish"));
    setSaveStatus(t("common.saving"));
    const { main } = result;
    agents.applyStoredAgents(result.agents);
    const openChat = () => {
      if (!scopeIsCurrent() || !selected()) return;
      setSaveStatus(t("onboarding.opening"));
      const pages: Partial<Record<PageRailPinnablePage, boolean>> = {};
      for (const page of answers?.pages ?? []) pages[page] = true;
      if (answers && goalFocuses(answers.goals, answers.task).includes("email") && emailAvailable()) pages.email = true;
      if (result.newWorkspace && !resume) layout.setFirstRunPins(pages);
      else
        for (const page of PAGE_RAIL_PINNABLE_PAGES) {
          if (pages[page]) layout.setRailPinned(page, true);
        }
      if (!resume) sidebar.pinSidebarItem({ kind: "agent", id: main.id });
      navigation.openCreatedAgent(main.id);
      const target = { accountId: props.accountId, serverId, agentId: main.id, threadId: main.threadId };
      if (!answers) {
        const historyProvider = journey.path === "plan" && model === null ? provider : null;
        setup.setFirstChat({ ...target, action: "resume", historyProvider, draft });
      } else {
        setup.setFirstChat({
          ...target,
          action: "start",
          answers,
          specialistIds: result.specialistIds,
          ...((resume ? resume.reviewOnly : result.guideReused) ? { after: new Date().toISOString() } : {}),
        });
      }
    };
    if (resume) openChat();
    else await setup.saveSetup(provider, result.model, journey, openChat);
  };

  if (resume) {
    const [busy, setBusy] = createSignal(false);
    const [error, setError] = createSignal<{ message: string; reference: string | null }>();
    const message = () => error()?.message ?? "";
    const reference = () => error()?.reference ?? null;
    const close = () => setup.setFirstChat({ ...resume, action: "resume", draft });
    const keepDraft = (next: FirstRunDraft) => {
      draft = next;
      saveFirstChat({ ...resume, action: "resume", draft });
    };
    async function apply(answers?: FirstRunAnswers) {
      if (!answers) return close();
      const provider = props.state.preferredProvider;
      if (!provider || busy()) return;
      setBusy(true);
      setError(undefined);
      try {
        await finish(provider, props.state.preferredModel, {}, answers);
      } catch (cause) {
        setError({ message: errorMessage(cause, t("onboarding.error.finish")), reference: errorReference(cause) });
        setBusy(false);
      }
    }
    return (
      <FirstRunChat
        initialName={initialName()}
        draft={draft}
        onDraft={keepDraft}
        historyProvider={resume.historyProvider}
        emailAvailable={emailAvailable()}
        crmAvailable={crmAvailable()}
        routinesAvailable={routinesAvailable()}
        saveStatus={saveStatus()}
        busy={busy()}
        error={message()}
        reference={reference()}
        onClearError={() => setError(undefined)}
        mobileConnect={mobileConnect}
        onBack={close}
        onFinish={(answers) => void apply(answers)}
      />
    );
  }
  return (
    <FirstRunFlow
      {...props}
      draft={draft}
      onDraft={(next) => {
        draft = next;
        saveSetupDraft(props.accountId, serverId, next);
      }}
      initialName={initialName()}
      emailAvailable={emailAvailable()}
      crmAvailable={crmAvailable()}
      routinesAvailable={routinesAvailable()}
      saveStatus={saveStatus()}
      startedHere={startedHere}
      onStartNew={startNew}
      mobileConnect={mobileConnect}
      onSave={finish}
    />
  );
}
