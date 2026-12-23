import { GlassView } from "expo-glass-effect";
import { Button, Spinner, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import { ChatComposer } from "@/features/chat/components/chat-composer";
import { ChatGlassButton } from "@/features/chat/components/chat-glass-icon-button";
import type { DashboardPageDraft } from "@/features/dashboard/model/dashboard-page-draft";
import type { MobileAgent } from "@/features/workspace/model/workspace-types";
import { type MenuAction, MenuView } from "@/shared/components/menu-view";
import { afterKeyboardDismiss } from "@/shared/lib/after-keyboard-dismiss";
import { composerBottomGap, composerKeyboardOffset } from "@/shared/lib/composer-metrics";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { useLiquidGlass } from "@/shared/lib/use-liquid-glass";
import { ChevronDown, CircleCheck, MessageCircle, type OpenBotIcon, Trash2, X } from "@/shared/ui/icons";

const CLEAR = "clear";
const PILL_HEIGHT = 40;
const PANEL_RADIUS = 20;
const NO_AGENTS: MobileAgent[] = [];

function GlassSurface({ radius, children }: { radius: number; children: ReactNode }) {
  const liquidGlass = useLiquidGlass();
  const [fallback] = useThemeColor(["default"]);
  return (
    <GlassView
      glassEffectStyle={liquidGlass ? "regular" : "none"}
      style={{
        borderRadius: radius,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: liquidGlass ? "transparent" : String(fallback),
      }}
    >
      {children}
    </GlassView>
  );
}

function PillContent({ icon: Icon, label, chevron = false }: { icon?: OpenBotIcon; label: string; chevron?: boolean }) {
  const [foreground, muted] = useThemeColor(["foreground", "muted"]);
  return (
    <View className="flex-row items-center gap-1.5 px-3.5" style={{ height: PILL_HEIGHT }}>
      {Icon ? <Icon color={String(foreground)} size={16} /> : null}
      <Typography.Paragraph className="font-medium" numberOfLines={1} style={[typeScale.preview, { maxWidth: 240 }]}>
        {label}
      </Typography.Paragraph>
      {chevron ? <ChevronDown color={String(muted)} size={14} /> : null}
    </View>
  );
}

function NotesPill({
  icon,
  label,
  rows,
  clearLabel,
  onSelect,
  onClear,
}: {
  icon: OpenBotIcon;
  label: string;
  rows: readonly { id: string; text: string }[];
  clearLabel: string;
  onSelect: (id: string) => void;
  onClear: () => void;
}) {
  const { theme } = useUniwind();
  const actions: MenuAction[] = [
    ...rows.map((row, index): MenuAction => ({ id: String(index), title: row.text })),
    { id: CLEAR, title: clearLabel, image: "trash", attributes: { destructive: true } },
  ];
  return (
    <MenuView
      colorScheme={theme === "dark" ? "dark" : "light"}
      actions={actions}
      onPressAction={({ nativeEvent }) => {
        void haptics.selection();
        if (nativeEvent.event === CLEAR) onClear();
        const row = rows[Number(nativeEvent.event)];
        if (row) onSelect(row.id);
      }}
    >
      <View accessible accessibilityRole="button" accessibilityLabel={label}>
        <GlassSurface radius={PILL_HEIGHT / 2}>
          <PillContent icon={icon} label={label} />
        </GlassSurface>
      </View>
    </MenuView>
  );
}

function StatusPanel({
  draft,
  agent,
  onOpenChat,
}: {
  draft: DashboardPageDraft;
  agent: string;
  onOpenChat: () => void;
}) {
  const { t, errorMessage } = useText();
  const [muted] = useThemeColor(["muted"]);
  const { status } = draft;
  if (!status) return null;
  const failed = status.kind === "failed";
  const text = failed
    ? `${t("dashboard.error.askUpdate")} ${errorMessage(status.error, t("dashboard.error.tryAgain"))}`
    : status.kind === "sent"
      ? t("dashboard.doc.sent", { agent })
      : t("dashboard.doc.updating", { agent });
  return (
    <GlassSurface radius={PANEL_RADIUS}>
      <View className="flex-row items-center gap-2 py-1 pr-1 pl-3.5" style={{ minHeight: PILL_HEIGHT }}>
        {status.kind === "sending" || status.kind === "waiting" ? <Spinner size="sm" color={String(muted)} /> : null}
        <Typography.Paragraph
          className={failed ? "min-w-0 shrink text-danger-text" : "min-w-0 shrink"}
          style={typeScale.preview}
          accessibilityLiveRegion="polite"
          accessibilityRole={failed ? "alert" : undefined}
        >
          {text}
        </Typography.Paragraph>
        {failed ? null : (
          <Button size="sm" variant="ghost" onPress={onOpenChat}>
            <Button.Label>{t("dashboard.doc.openChatShort")}</Button.Label>
          </Button>
        )}
      </View>
    </GlassSurface>
  );
}

function BarComposer({
  draft,
  autoFocus,
  focusKey,
  sendsEmpty = false,
  sending = false,
  retryVersion = 0,
  agent,
  fieldLabel,
  placeholder,
  sendLabel,
  onChange,
  onSend,
}: {
  draft: string;
  autoFocus: boolean;
  focusKey: string;
  sendsEmpty?: boolean;
  sending?: boolean;
  retryVersion?: number;
  agent: string;
  fieldLabel: string;
  placeholder: string;
  sendLabel: string;
  onChange: (text: string) => void;
  onSend: (text: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const liquidGlass = useLiquidGlass();
  const fullWidth = useSharedValue(1);
  const [focusVersion, setFocusVersion] = useState(0);
  const [foreground, muted, fieldBackground, raised, action, actionForeground] = useThemeColor([
    "foreground",
    "muted",
    "default",
    "surface-tertiary",
    "accent",
    "accent-foreground",
  ]);
  useEffect(() => {
    if (autoFocus && focusKey) setFocusVersion((version) => version + 1);
  }, [autoFocus, focusKey]);
  return (
    <ChatComposer
      sendRetryVersion={retryVersion}
      replyTarget={null}
      replyFocusVersion={0}
      onCancelReply={() => undefined}
      mentionAgents={NO_AGENTS}
      action={action}
      actionForeground={actionForeground}
      agentName={agent}
      fieldLabel={fieldLabel}
      sendLabel={sendLabel}
      sendsEmpty={sendsEmpty}
      placeholder={placeholder}
      bottomInset={insets.bottom}
      disabled={false}
      draft={draft}
      fallbackBackground={fieldBackground}
      foreground={foreground}
      liquidGlassAvailable={liquidGlass}
      muted={muted}
      raised={raised}
      onChangeDraft={onChange}
      onSend={(text) => {
        if (sending) return false;
        afterKeyboardDismiss(() => onSend(text));
        return true;
      }}
      keyboardProgress={fullWidth}
      focusVersion={focusVersion}
    />
  );
}

export function DashboardAskBar({
  draft,
  agent,
  commenting,
  model,
  onHeight,
  onShowPart,
  onOpenChat,
  onOpenModel,
  onClose,
}: {
  draft: DashboardPageDraft;
  agent: string;
  commenting: boolean;
  model: string | null;
  onHeight: (height: number) => void;
  onShowPart: (partId: string) => void;
  onOpenChat: () => void;
  onOpenModel: () => void;
  onClose: () => void;
}) {
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const liquidGlass = useLiquidGlass();
  const [foreground, fallback] = useThemeColor(["foreground", "default"]);
  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  const keyboardOffset = composerKeyboardOffset(insets.bottom);
  const barStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, Math.abs(keyboardHeight.get()) - keyboardOffset) }],
  }));
  useEffect(() => () => onHeight(0), [onHeight]);
  const { editing } = draft;
  const asking = draft.askOpen && !editing;
  const statusOnly = draft.status !== null && !editing && !asking && !commenting;
  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute inset-x-0 bottom-0"
      style={barStyle}
      onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
    >
      <View
        pointerEvents="box-none"
        className="gap-2"
        style={{
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
          paddingBottom: editing || asking ? 0 : composerBottomGap(insets.bottom),
        }}
      >
        {draft.status && !statusOnly && !editing ? (
          <View className="flex-row" pointerEvents="box-none">
            <View className="shrink">
              <StatusPanel draft={draft} agent={agent} onOpenChat={onOpenChat} />
            </View>
          </View>
        ) : null}
        <View className="flex-row items-center gap-2" pointerEvents="box-none">
          {statusOnly ? (
            <View className="min-w-0 flex-1 flex-row" pointerEvents="box-none">
              <View className="shrink">
                <StatusPanel draft={draft} agent={agent} onOpenChat={onOpenChat} />
              </View>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              alwaysBounceVertical={false}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              className="min-w-0 flex-1"
              contentContainerStyle={{ gap: 8 }}
            >
              {editing ? (
                <>
                  <GlassSurface radius={PILL_HEIGHT / 2}>
                    <PillContent
                      icon={MessageCircle}
                      label={t("dashboard.doc.comment.label", { part: editing.part.label })}
                    />
                  </GlassSurface>
                  {editing.text === "" ? null : (
                    <ChatGlassButton
                      accessibilityLabel={t("dashboard.doc.comment.remove")}
                      fallbackBackground={fallback}
                      liquidGlassAvailable={liquidGlass}
                      height={PILL_HEIGHT}
                      width={PILL_HEIGHT}
                      onPress={() => {
                        void haptics.selection();
                        draft.removeComment(editing.id);
                      }}
                    >
                      <Trash2 color={String(foreground)} size={18} />
                    </ChatGlassButton>
                  )}
                </>
              ) : (
                <>
                  {commenting && !draft.hasNotes ? (
                    <GlassSurface radius={PILL_HEIGHT / 2}>
                      <PillContent icon={MessageCircle} label={t("dashboard.doc.comment.modeOn")} />
                    </GlassSurface>
                  ) : null}
                  {asking && draft.pendingChoices.length > 0 ? (
                    <NotesPill
                      icon={CircleCheck}
                      label={t("dashboard.doc.choice.count", { count: draft.pendingChoices.length })}
                      rows={draft.pendingChoices.map((choice) => ({
                        id: choice.part.id,
                        text: t("dashboard.doc.choice.row", { choice: choice.label, part: choice.part.label }),
                      }))}
                      clearLabel={t("dashboard.doc.choice.clear")}
                      onSelect={onShowPart}
                      onClear={draft.clearChoices}
                    />
                  ) : null}
                  {asking && draft.pendingComments.length > 0 ? (
                    <NotesPill
                      icon={MessageCircle}
                      label={t("dashboard.doc.comment.count", { count: draft.pendingComments.length })}
                      rows={draft.pendingComments.map((comment) => ({ id: comment.id, text: comment.text }))}
                      clearLabel={t("dashboard.doc.comment.clear")}
                      onSelect={draft.editComment}
                      onClear={draft.clearComments}
                    />
                  ) : null}
                  {asking && model ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${t("mobile.agent.runtime.model")}, ${model}`}
                      style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
                      onPress={() => {
                        void haptics.selection();
                        onOpenModel();
                      }}
                    >
                      <GlassSurface radius={PILL_HEIGHT / 2}>
                        <PillContent label={model} chevron />
                      </GlassSurface>
                    </Pressable>
                  ) : null}
                </>
              )}
            </ScrollView>
          )}
          <ChatGlassButton
            accessibilityLabel={t("common.close")}
            fallbackBackground={fallback}
            liquidGlassAvailable={liquidGlass}
            height={PILL_HEIGHT}
            width={PILL_HEIGHT}
            onPress={() => {
              void haptics.impact("soft");
              onClose();
            }}
          >
            <X color={String(foreground)} size={20} />
          </ChatGlassButton>
        </View>
      </View>
      {editing ? (
        <BarComposer
          key="comment"
          draft={draft.editingText}
          autoFocus
          focusKey={editing.id}
          agent={agent}
          fieldLabel={t("dashboard.doc.comment.label", { part: editing.part.label })}
          placeholder={t("dashboard.doc.comment.placeholder")}
          sendLabel={t("dashboard.doc.comment.save")}
          onChange={draft.setEditingText}
          onSend={draft.saveComment}
        />
      ) : asking ? (
        <BarComposer
          key="ask"
          draft={draft.text}
          autoFocus={draft.askFocus}
          focusKey="ask"
          sendsEmpty={draft.hasNotes}
          sending={draft.sending}
          retryVersion={draft.failures}
          agent={agent}
          fieldLabel={t("dashboard.doc.ask.label", { agent })}
          placeholder={draft.hasNotes ? t("dashboard.doc.ask.placeholderComments") : t("dashboard.doc.ask.placeholder")}
          sendLabel={t("dashboard.doc.ask.send")}
          onChange={draft.setText}
          onSend={(text) => void draft.send(text)}
        />
      ) : null}
    </Animated.View>
  );
}
