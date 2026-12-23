import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { Image } from "expo-image";
import { Button, Spinner, Typography } from "heroui-native";
import { HeroUINativeProvider } from "heroui-native/provider";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  PermissionsAndroid,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { AvatarThumbnail } from "@/features/agents/components/bloub-avatar";
import { useAppLock } from "@/features/app-lock/model/app-lock";
import { liveVoice } from "@/features/chat/components/composer-voice";
import type { ChatAttachment } from "@/features/chat/components/use-chat-attachments";
import { voiceDictationRunning } from "@/features/chat/components/use-voice-dictation";
import { beginVoiceCall, closeVoiceCall, useVoiceCall, type VoiceCallOwner } from "@/features/voice/model/voice-call";
import { useText } from "@/shared/lib/text";
import { ArrowUp, AudioLines, ImagePlus, Maximize2, ScanLine, X } from "@/shared/ui/icons";
import { assistant } from "./assistant-native";
import { panelActive, useAssistantPanel } from "./assistant-panel-controller";
import { PanelButton, PanelVoiceControls, usePanelColors } from "./assistant-panel-controls";
import { useShortcutAgent } from "./model/shortcut-agent";
import type { ShortcutTarget } from "./model/shortcut-target";

interface PanelProps {
  gesture: string;
  hasScreenshot: boolean;
}

export function AssistantPanel(props: PanelProps) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <HeroUINativeProvider>
          <PanelContent {...props} />
        </HeroUINativeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function endPanelCall(owner: VoiceCallOwner) {
  const { request, live } = useVoiceCall.getState();
  if (request?.owner !== owner) return;
  if (live?.open && !live.exit) live.end();
  closeVoiceCall(request.id);
}

function PanelContent({ gesture, hasScreenshot }: PanelProps) {
  const { t } = useText();
  const { gesture: current, chat: active, missing } = useAssistantPanel();
  const locked = useAppLock((state) => state.locked || state.status === "failed");
  const covered = useAppLock((state) => state.covered);
  const hidden = locked || covered;
  const chat = !hidden && current === gesture ? active : null;
  const agent = chat?.agent;
  const [text, setText] = useState("");
  const [file, setFile] = useState<ChatAttachment | null>(null);
  const { height } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [screenAvailable, setScreenAvailable] = useState(hasScreenshot);
  const [screenHint, setScreenHint] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [voiceTarget, setVoiceTarget] = useState<ShortcutTarget | null>(null);
  const [microphoneOff, setMicrophoneOff] = useState(false);
  const interacted = useRef(false);
  const [owner] = useState<VoiceCallOwner>(() => ({
    canResume: () => {
      const currentChat = useAssistantPanel.getState().chat;
      return Boolean(currentChat?.online && currentChat.canSend && panelActive(gesture) && !voiceDictationRunning());
    },
  }));
  const { request, live } = useVoiceCall();
  const calling = request?.owner === owner;
  const writable = chat?.online && chat.canSend;
  const [screenEnabled] = useState(() => assistant?.preferences().screenshot);
  const canSend = Boolean(text.trim() || file);
  const voice = calling && live?.open && agent ? liveVoice(live, agent.name, t) : null;
  const colors = usePanelColors(agent);
  const recipient = chat?.recipient;

  function stop() {
    endPanelCall(owner);
  }
  function close(open: boolean) {
    interacted.current = true;
    stop();
    void assistant?.closePanel(gesture, open);
  }

  useLayoutEffect(() => {
    if (!gesture) return;
    useAssistantPanel.setState({ gesture, chat: null, missing: false });
    const timer = setTimeout(() => setWaiting(false), 5000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "background") return;
      interacted.current = true;
      endPanelCall(owner);
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
      endPanelCall(owner);
      if (useAssistantPanel.getState().gesture === gesture)
        useAssistantPanel.setState({ gesture: null, chat: null, missing: false });
    };
  }, [gesture, owner]);

  useLayoutEffect(() => {
    if (!recipient) return;
    return () => {
      setText("");
      setFile(null);
      setExpanded(false);
      setScreenHint(false);
      setLoading(false);
      endPanelCall(owner);
    };
  }, [recipient, owner]);

  useEffect(() => {
    if (hidden || (calling && !writable)) {
      interacted.current = true;
      endPanelCall(owner);
    }
  }, [hidden, calling, writable, owner]);

  const start = useCallback(
    (automatic: boolean) => {
      interacted.current = true;
      if (
        !writable ||
        !chat?.voiceReady ||
        !chat.voiceMode ||
        useVoiceCall.getState().request ||
        voiceDictationRunning() ||
        !panelActive(gesture) ||
        useAssistantPanel.getState().chat !== chat
      )
        return;
      if (automatic && !assistant?.takeGesture(gesture)) return;
      const target = useShortcutAgent.getState().target;
      if (!target || target.serverId !== chat.agent.serverId || target.agentId !== chat.agent.id) return;
      setMicrophoneOff(false);
      void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
        .then((permission) => {
          if (permission === PermissionsAndroid.RESULTS.GRANTED) setVoiceTarget(target);
          else setMicrophoneOff(true);
        })
        .catch(() => setMicrophoneOff(true));
    },
    [gesture, chat, writable],
  );

  useEffect(() => {
    if (!voiceTarget) return;
    if (locked || missing || voiceTarget !== useShortcutAgent.getState().target) {
      setVoiceTarget(null);
      return;
    }
    if (!chat) return;
    setVoiceTarget(null);
    if (
      !chat.voiceMode ||
      !writable ||
      !owner.canResume() ||
      useVoiceCall.getState().request ||
      useAssistantPanel.getState().chat !== chat ||
      chat.agent.id !== voiceTarget.agentId ||
      chat.agent.serverId !== voiceTarget.serverId
    )
      return;
    beginVoiceCall({ kind: "agent", serverId: voiceTarget.serverId, id: voiceTarget.agentId }, chat.voiceMode, owner);
  }, [voiceTarget, locked, missing, chat, writable, owner]);

  useEffect(() => {
    if (!interacted.current && chat?.startVoice && writable && chat.voiceReady) start(true);
  }, [chat, writable, start]);

  async function attach() {
    interacted.current = true;
    if (!panelActive(gesture) || loading) return;
    setMicrophoneOff(false);
    if (!screenAvailable) {
      setScreenHint(true);
      return;
    }
    setLoading(true);
    const image = await assistant?.screenshot(gesture).catch(() => null);
    if (!recipient || recipient !== useAssistantPanel.getState().chat?.recipient) return;
    setLoading(false);
    if (!panelActive(gesture)) return;
    if (!image) {
      setScreenHint(true);
      setScreenAvailable(false);
      return;
    }
    setFile({
      id: gesture,
      name: "Screenshot.jpg",
      mimeType: "image/jpeg",
      base64: image.base64,
      size: image.size,
      dimensions: { width: image.width, height: image.height },
    });
  }

  function send() {
    interacted.current = true;
    if (!loading && chat?.send(text.trim(), file)) {
      if (file) setScreenAvailable(false);
      setText("");
      setFile(null);
      setExpanded(false);
      setScreenHint(false);
      setMicrophoneOff(false);
    }
  }

  const subtitle = hidden
    ? t("mobile.widget.locked.detail")
    : !chat
      ? missing
        ? t("mobile.settings.shortcuts.none")
        : waiting
          ? t("common.loading")
          : t("mobile.settings.assistant.title")
      : calling && !voice
        ? t("mobile.chat.liveVoice.phase.starting")
        : chat.online
          ? chat.serverName
          : t("mobile.chat.liveVoice.phase.offline");
  const detail = !chat
    ? null
    : calling
      ? live?.error || live?.caption || null
      : microphoneOff
        ? t("mobile.chat.dictation.microphoneOffTitle")
        : chat.status
          ? chat.status
          : screenHint
            ? t("mobile.settings.assistant.screenUnavailable")
            : !chat.online && chat.canSend && canSend
              ? t("mobile.chat.outbox.sendsWhenOnline")
              : chat.reply !== null
                ? chat.reply || t("mobile.chat.activity.thinking")
                : chat.online && !chat.canSend
                  ? t("mobile.chat.viewOnly")
                  : writable && chat.voiceReady && !chat.voiceMode
                    ? t("mobile.settings.shortcuts.voice.noVoice")
                    : null;

  const compact = Boolean(chat?.canSend && !calling && !detail && !file);
  const showTools = compact || calling;
  const offer = screenEnabled && !file && (screenAvailable || !hasScreenshot) && !screenHint;
  const voiceStatus =
    voice?.bar.title ?? t("mobile.chat.liveVoice.status", { name: agent?.name ?? "", phase: subtitle });
  const prompt = chat?.reply
    ? t("mobile.settings.assistant.followUp")
    : t("mobile.chat.composer.ask", { name: agent?.name ?? "" });
  const toolColor = showTools ? colors.toolInk : colors.ink;
  const controls = (
    <View className="flex-row items-center" style={{ gap: showTools ? 6 : 0 }}>
      {chat?.canSend ? (
        <PanelButton
          label={t("mobile.settings.shortcuts.send.openChat")}
          style={showTools ? colors.tool : undefined}
          onPress={() => close(true)}
        >
          <Maximize2 size={20} color={toolColor} />
        </PanelButton>
      ) : null}
      <PanelButton label={t("common.close")} style={showTools ? colors.tool : undefined} onPress={() => close(false)}>
        <X size={20} color={toolColor} />
      </PanelButton>
    </View>
  );
  const avatar = agent ? (
    <View accessible={compact} accessibilityLabel={compact ? agent.name : undefined}>
      <AvatarThumbnail
        size={calling ? 32 : 40}
        seed={agent.avatarSeed}
        hue={agent.avatarHue ?? null}
        color={agent.avatarColor}
      />
    </View>
  ) : null;
  const screenshotButton = offer ? (
    <Button
      variant="ghost"
      isIconOnly={!compact}
      accessibilityLabel={compact ? t("mobile.settings.assistant.askScreen") : t("mobile.settings.assistant.attach")}
      accessibilityHint={compact ? t("mobile.settings.assistant.attach") : undefined}
      onPress={() => void attach()}
      isDisabled={loading}
      style={
        compact
          ? [colors.tool, { height: 44, flexShrink: 1, paddingHorizontal: 12, gap: 8 }]
          : { width: 44, height: 44 }
      }
    >
      {loading ? (
        <Spinner size="sm" color={toolColor} />
      ) : compact ? (
        <ScanLine size={20} color={colors.toolAccent} />
      ) : (
        <ImagePlus size={20} color={colors.ink} />
      )}
      {compact ? (
        <Typography
          type="body-sm"
          className="font-medium"
          style={{ color: colors.toolInk, flexShrink: 1 }}
          numberOfLines={1}
        >
          {t("mobile.settings.assistant.askScreen")}
        </Typography>
      ) : null}
    </Button>
  ) : null;
  return (
    <View className="flex-1 bg-drawer-scrim/30">
      <Pressable className="absolute inset-0" accessible={false} onPress={() => close(false)} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }} pointerEvents="box-none">
        <SafeAreaView
          pointerEvents="box-none"
          style={{ flex: 1, justifyContent: "flex-end", alignItems: "center", paddingHorizontal: 12 }}
        >
          <View pointerEvents="box-none" className="mb-3 w-full max-w-xl" style={{ gap: 10, flexShrink: 1 }}>
            {showTools ? (
              <View pointerEvents="box-none" className="flex-row items-center justify-between gap-2">
                {calling ? (
                  <View
                    className="flex-row items-center gap-1"
                    style={[colors.tool, { minHeight: 44, flexShrink: 1, paddingLeft: 6, paddingRight: 12 }]}
                  >
                    {avatar}
                    <Typography
                      type="body-sm"
                      accessibilityLiveRegion="polite"
                      numberOfLines={1}
                      ellipsizeMode="head"
                      style={{ color: colors.toolInk, flexShrink: 1 }}
                    >
                      {voiceStatus}
                    </Typography>
                  </View>
                ) : (
                  (screenshotButton ??
                  (!chat?.online ? (
                    <View className="justify-center px-3" style={[colors.tool, { minHeight: 44 }]}>
                      <Typography type="body-sm" style={{ color: colors.toolInk }}>
                        {subtitle}
                      </Typography>
                    </View>
                  ) : (
                    <View />
                  )))
                )}
                {controls}
              </View>
            ) : null}
            <View style={[colors.surface, { padding: 10, gap: 8, flexShrink: 1 }]}>
              {!showTools ? (
                <View className="flex-row items-center gap-2">
                  {avatar ?? <AudioLines size={24} color={colors.ink} />}
                  <View className="flex-1">
                    <Typography type="body" className="font-semibold" numberOfLines={1} style={{ color: colors.ink }}>
                      {agent?.name ?? t("mobile.liveActivity.appName")}
                    </Typography>
                    <Typography
                      type="body-sm"
                      style={{ color: colors.muted }}
                      numberOfLines={2}
                      accessibilityLiveRegion="polite"
                    >
                      {subtitle}
                    </Typography>
                  </View>
                  {controls}
                </View>
              ) : null}
              {detail && !file ? (
                <ScrollView className="max-h-40 px-2" style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                  <Typography type="body" selectable style={{ color: colors.ink }}>
                    {detail}
                  </Typography>
                </ScrollView>
              ) : null}
              {voice ? (
                <PanelVoiceControls voice={voice} colors={colors} />
              ) : calling ? (
                <Button variant="ghost" style={{ height: 44 }} onPress={stop}>
                  <Spinner size="sm" color={colors.ink} />
                  <Button.Label style={{ color: colors.ink }}>{t("mobile.chat.liveVoice.end")}</Button.Label>
                </Button>
              ) : chat?.canSend && agent ? (
                <>
                  {file ? (
                    <View
                      className="flex-row items-center gap-2 rounded-[22px] p-2"
                      style={{ backgroundColor: colors.inset, flexShrink: 1 }}
                    >
                      <Pressable
                        className="flex-1 flex-row items-center gap-3"
                        accessibilityRole="button"
                        accessibilityLabel={t("mobile.chat.attachment.preview", { name: file.name })}
                        accessibilityState={{ expanded }}
                        onPress={() => {
                          Keyboard.dismiss();
                          setExpanded(!expanded);
                        }}
                      >
                        <Image
                          source={{ uri: `data:image/jpeg;base64,${file.base64}` }}
                          cachePolicy="none"
                          style={{
                            width: expanded ? "100%" : 36,
                            height: expanded ? height * 0.4 : 76,
                            borderRadius: 8,
                          }}
                          contentFit="contain"
                        />
                        {!expanded ? (
                          <View className="flex-1">
                            <Typography type="body" className="font-semibold" style={{ color: colors.ink }}>
                              {t("mobile.settings.assistant.screenshot")}
                            </Typography>
                            <Typography type="body-sm" style={{ color: colors.muted }}>
                              {chat.online
                                ? t("mobile.settings.assistant.ready")
                                : t("mobile.chat.outbox.sendsWhenOnline")}
                            </Typography>
                          </View>
                        ) : null}
                      </Pressable>
                      <PanelButton
                        label={t("common.remove")}
                        onPress={() => {
                          setFile(null);
                          setExpanded(false);
                          setScreenAvailable(false);
                        }}
                      >
                        <X size={18} color={colors.ink} />
                      </PanelButton>
                    </View>
                  ) : null}
                  <View
                    className="flex-row items-end gap-1"
                    style={compact ? undefined : { backgroundColor: colors.inset, borderRadius: 26, padding: 4 }}
                  >
                    {compact ? <View style={{ marginBottom: 2 }}>{avatar}</View> : screenshotButton}
                    <TextInput
                      className="max-h-28 min-h-11 flex-1 px-2 text-base"
                      style={{ color: colors.ink, paddingVertical: 10 }}
                      placeholderTextColor={colors.muted}
                      placeholder={prompt}
                      accessibilityLabel={prompt}
                      multiline
                      maxLength={INPUT_LIMITS.messageText}
                      value={text}
                      onChangeText={setText}
                      onFocus={() => {
                        interacted.current = true;
                        setMicrophoneOff(false);
                        setExpanded(false);
                      }}
                    />
                    {canSend ? (
                      <PanelButton
                        label={t("mobile.chat.composer.send")}
                        onPress={send}
                        disabled={loading}
                        style={{ backgroundColor: colors.primary }}
                      >
                        <ArrowUp size={22} strokeWidth={2} color={colors.onPrimary} />
                      </PanelButton>
                    ) : (
                      <PanelButton
                        label={t("mobile.chat.liveVoice.start")}
                        onPress={() => start(false)}
                        disabled={!writable || Boolean(request) || !chat.voiceReady || !chat.voiceMode || loading}
                        style={{ backgroundColor: colors.primary }}
                      >
                        <AudioLines size={22} strokeWidth={2} color={colors.onPrimary} />
                      </PanelButton>
                    )}
                  </View>
                </>
              ) : (
                <Button variant="secondary" onPress={() => close(true)}>
                  {t(
                    chat
                      ? "mobile.settings.shortcuts.send.openChat"
                      : missing
                        ? "mobile.settings.shortcuts.card.noAgent.action"
                        : "mobile.share.extension.openApp",
                  )}
                </Button>
              )}
            </View>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}
