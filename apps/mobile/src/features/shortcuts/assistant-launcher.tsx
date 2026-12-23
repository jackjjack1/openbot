import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useAppLock } from "@/features/app-lock/model/app-lock";
import { useMobileSession } from "@/features/auth/context/mobile-session-context";
import { voiceDictationRunning } from "@/features/chat/components/use-voice-dictation";
import { replyVoiceReady } from "@/features/voice/model/reply-voice";
import { beginVoiceCall, useVoiceCall } from "@/features/voice/model/voice-call";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { useAppForeground } from "@/shared/lib/use-app-foreground";
import { type AssistantRequest, assistant, assistantNavigation } from "./assistant-native";
import { shortcutAccountKey, useShortcutAgent } from "./model/shortcut-agent";
import { useAgentAccess, useVoiceChoice } from "./shortcut-voice-call";

type OpenChat = (agentId: string, serverId: string) => void;
const CONNECT_LIMIT_MS = 12_000;

export function AssistantLauncher({ openChat }: { openChat: OpenChat }) {
  const [request, setRequest] = useState<AssistantRequest | null>(null);
  useEffect(() => {
    if (assistant?.panelVisible?.()) return;
    return assistantNavigation.setNavigator(setRequest);
  }, []);
  if (!request) return null;
  return <PendingAssistant request={request} openChat={openChat} clear={setRequest} />;
}

function PendingAssistant({
  request,
  openChat,
  clear,
}: {
  request: AssistantRequest;
  openChat: OpenChat;
  clear: (value: null) => void;
}) {
  const { session } = useMobileSession();
  const choice = useShortcutAgent();
  const target = choice.target;
  const serverId = target?.serverId ?? "";
  const agentId = target?.agentId ?? "";
  const foreground = useAppForeground();
  const locked = useAppLock((state) => state.locked);
  const unlocked = useAppLock((state) => state.status === "ready" && !state.locked && !state.covered);
  const loaded = useMobileWorkspaceSelector((state) => state.serverDirectoryState !== "loading");
  const server = useMobileWorkspaceSelector((state) => state.servers.find((item) => item.id === serverId));
  const found = useMobileWorkspaceSelector((state) =>
    state.agents.some((agent) => agent.id === agentId && agent.serverId === serverId),
  );
  const { known, viewOnly, denied } = useAgentAccess(serverId, agentId);
  const voice = useVoiceChoice(serverId);
  const [expired, setExpired] = useState<AssistantRequest | null>(null);
  const handled = useRef<AssistantRequest | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setExpired(request), CONNECT_LIMIT_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") clear(null);
    });
    return () => {
      subscription.remove();
      clearTimeout(timer);
    };
  }, [request, clear]);

  useEffect(() => {
    if (locked) setExpired(request);
  }, [locked, request]);

  useEffect(() => {
    if (!session || !foreground || !unlocked || handled.current === request) return;
    if (choice.account !== shortcutAccountKey(session.apiUrl, session.user.id) || choice.saving) return;
    const wantsVoice =
      target?.startVoice &&
      request.gesture &&
      !viewOnly &&
      !useVoiceCall.getState().request &&
      !voiceDictationRunning();
    const connecting = server?.state === "connecting" || server?.state === "unknown";
    if (target && expired !== request) {
      if ((!found && !loaded) || (connecting && (!found || wantsVoice))) return;
      if (found && wantsVoice && server?.state === "online" && (!known || !voice.ready)) return;
    }
    handled.current = request;
    clear(null);
    if (!target || !found || !server || denied || assistant?.status() === "other") {
      router.navigate("/settings/shortcuts");
      return;
    }
    openChat(agentId, serverId);
    if (!wantsVoice || expired === request || !known || server.state !== "online" || !voice.ready) return;
    if (AppState.currentState !== "active" || !assistant?.takeGesture(request.gesture)) return;
    const mode = voice.gptLive ? "gpt" : voice.phoneVoice && replyVoiceReady() ? "phone" : null;
    if (mode) beginVoiceCall({ kind: "agent", serverId, id: agentId }, mode);
    else router.push("/settings/voice");
  }, [
    session,
    foreground,
    unlocked,
    choice,
    request,
    target,
    loaded,
    found,
    server,
    expired,
    known,
    viewOnly,
    denied,
    voice,
    clear,
    openChat,
    agentId,
    serverId,
  ]);

  return null;
}
