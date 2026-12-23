import type { SkillSuggestionEvent } from "@openbot/contracts/ipc";
import { Button, Spinner, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { createContext, useContext, useEffect, useRef } from "react";
import { View } from "react-native";
import { create } from "zustand";
import { showFailureAlert } from "@/features/analytics/failure-reports";
import { useChatCardSurface } from "@/features/chat/components/chat-bubble-fill";
import { dismissAppSuggestion, useAppSuggestionDismissals } from "@/features/chat/model/app-suggestion-dismissals";
import { useMobileWorkspaceActions } from "@/features/workspace/context/mobile-workspace-context";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { Check, Puzzle } from "@/shared/ui/icons";

const BUTTON_SHAPE = "rounded-[8px]";
const ICON_SIZE = 44;

type SkillSuggestionPress = "pending" | "sent" | "saved";

const useSkillSuggestionPresses = create<{ presses: ReadonlyMap<string, SkillSuggestionPress> }>(() => ({
  presses: new Map(),
}));

function setSkillSuggestionPress(key: string, press: SkillSuggestionPress | null): void {
  const presses = new Map(useSkillSuggestionPresses.getState().presses);
  if (press) presses.set(key, press);
  else presses.delete(key);
  useSkillSuggestionPresses.setState({ presses });
}

export interface SkillSuggestionReply {
  agentId: string | null;
  focused: boolean;
  turnActive: boolean;
  sendReply: ((text: string) => boolean) | null;
}

export const SkillSuggestionReplyContext = createContext<SkillSuggestionReply>({
  agentId: null,
  focused: false,
  turnActive: false,
  sendReply: null,
});

export function ChatSkillSuggestion({
  serverId,
  messageId,
  suggestion,
  saved,
}: {
  serverId: string;
  messageId: string;
  suggestion: SkillSuggestionEvent;
  saved: boolean;
}) {
  const { t, errorMessage } = useText();
  const card = useChatCardSurface();
  const muted = useThemeColor("muted");
  const { saveSkillSuggestion } = useMobileWorkspaceActions();
  const reply = useContext(SkillSuggestionReplyContext);
  const latestReply = useRef(reply);
  latestReply.current = reply;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const key = `${serverId}\n${reply.agentId ?? ""}\n${messageId}`;
  const press = useSkillSuggestionPresses((store) => store.presses.get(key) ?? null);
  const dismissed = useAppSuggestionDismissals((store) => store.ids.includes(messageId));
  const creates = suggestion.action === "create";
  const name = suggestion.skillName;
  const connected = saved || press === "saved";
  const busy = !connected && (press === "pending" || (press === "sent" && reply.turnActive));
  const canSave = !connected && !busy && press !== "sent" && Boolean(reply.agentId && reply.sendReply);
  const frame = "w-full max-w-[92%] self-start";

  const save = async () => {
    const agentId = reply.agentId;
    if (!agentId || useSkillSuggestionPresses.getState().presses.has(key)) return;
    void haptics.selection();
    setSkillSuggestionPress(key, "pending");
    let failure: unknown = null;
    const result = await saveSkillSuggestion({ agentId, messageId }, serverId).catch((error: unknown) => {
      failure = error;
      return null;
    });
    if (result?.saved) {
      setSkillSuggestionPress(key, "saved");
      return;
    }
    if (
      !mounted.current ||
      !latestReply.current.focused ||
      latestReply.current.agentId !== agentId ||
      useAppSuggestionDismissals.getState().ids.includes(messageId)
    ) {
      setSkillSuggestionPress(key, null);
      return;
    }
    const { sendReply, turnActive } = latestReply.current;
    const replyText = creates
      ? t("mobile.chat.skillSuggestion.saveReply")
      : t("mobile.chat.skillSuggestion.updateReply");
    if (result && sendReply && !turnActive && sendReply(replyText)) {
      setSkillSuggestionPress(key, "sent");
      return;
    }
    setSkillSuggestionPress(key, null);
    showFailureAlert(
      failure,
      "memory",
      t("mobile.chat.skillSuggestion.saveFailed"),
      failure ? errorMessage(failure, t("mobile.chat.tryAgain")) : undefined,
    );
  };

  if (dismissed && !connected)
    return (
      <View className={`${frame} flex-row items-center gap-2 px-1`}>
        <Typography type="body-xs" className="flex-1 text-text-secondary" accessibilityLiveRegion="polite">
          {t("mobile.chat.appSuggestion.skipped", { name })}
        </Typography>
        <Button
          size="sm"
          variant="ghost"
          className={BUTTON_SHAPE}
          onPress={() => {
            void haptics.selection();
            dismissAppSuggestion(messageId, false);
          }}
        >
          <Button.Label className="font-sans font-semibold">{t("mobile.chat.appSuggestion.undo")}</Button.Label>
        </Button>
      </View>
    );

  return (
    <View className={`${frame} gap-3 rounded-[20px] ${card.fillClass} p-3`} style={card.style}>
      <View className="flex-row items-start gap-3">
        <View className="items-center justify-center" style={{ width: ICON_SIZE, height: ICON_SIZE }}>
          <Puzzle color={String(muted)} size={24} />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Typography weight="medium" numberOfLines={1}>
            {name}
          </Typography>
          <Typography type="body-xs" className="text-text-secondary">
            {suggestion.question}
          </Typography>
        </View>
      </View>
      {connected ? (
        <View className="flex-row items-center justify-end gap-1.5 pr-1" accessibilityLiveRegion="polite">
          <Check color={String(muted)} size={16} />
          <Typography type="body-xs" className="text-text-secondary">
            {creates ? t("mobile.chat.skillSuggestion.saved") : t("mobile.chat.skillSuggestion.updated")}
          </Typography>
        </View>
      ) : (
        <View className="flex-row items-center justify-end gap-2">
          <Button
            size="sm"
            variant="tertiary"
            className={BUTTON_SHAPE}
            accessibilityLabel={t("mobile.chat.appSuggestion.skipNamed", { name })}
            onPress={() => {
              void haptics.selection();
              dismissAppSuggestion(messageId, true);
            }}
          >
            <Button.Label className="font-sans font-semibold">{t("mobile.chat.appSuggestion.skip")}</Button.Label>
          </Button>
          {busy ? (
            <View
              className="px-3"
              accessible
              accessibilityLabel={
                creates ? t("mobile.chat.skillSuggestion.saving") : t("mobile.chat.skillSuggestion.updating")
              }
              accessibilityLiveRegion="polite"
            >
              <Spinner size="sm" color={String(muted)} />
            </View>
          ) : canSave ? (
            <Button
              size="sm"
              className={BUTTON_SHAPE}
              accessibilityLabel={
                creates
                  ? t("mobile.chat.skillSuggestion.saveNamed", { name })
                  : t("mobile.chat.skillSuggestion.updateNamed", { name })
              }
              onPress={() => void save()}
            >
              <Button.Label className="font-sans font-semibold">
                {creates ? t("mobile.chat.skillSuggestion.save") : t("mobile.chat.skillSuggestion.update")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      )}
    </View>
  );
}
