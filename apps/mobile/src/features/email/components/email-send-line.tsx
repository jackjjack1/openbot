import { useIsFocused } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, View, type ViewInstance } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  FadeOutUp,
  interpolate,
  interpolateColor,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useCSSVariable } from "uniwind";
import {
  ENVELOPE_RADIUS,
  EnvelopeAddress,
  EnvelopeFlap,
  useEnvelopeColors,
} from "@/features/email/components/email-envelope";
import { TITLE_BOTTOM_PADDING } from "@/features/email/components/email-large-title";
import { useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import type { EmailMailbox, MailboxNotice } from "@/features/email/model/email-mailbox-store";
import {
  type EmailSendFlight,
  flightTarget,
  landFlight,
  registerFlightTarget,
  type SendRecipients,
  useEmailSendStatus,
  type WindowRect,
} from "@/features/email/model/send-status";
import { useColumnWidth } from "@/shared/components/adaptive-split";
import { type LargeTitleScroll, SUBTITLE_TRANSITION } from "@/shared/components/large-title";
import { haptics } from "@/shared/lib/haptics";
import { useReducedMotion } from "@/shared/lib/motion";
import { isAndroid } from "@/shared/lib/platform";
import { type MobileText, useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { Check, Mail } from "@/shared/ui/icons";

const ICON_WIDTH = 18;
const ICON_HEIGHT = 13;
const FLIGHT_MS = 640;
const TICK_MS = 250;
const LINE_ENTER = FadeInDown.duration(220).withInitialValues({ transform: [{ translateY: 5 }] });
const LINE_EXIT = FadeOutUp.duration(160).withTargetValues({ transform: [{ translateY: -5 }] });
const BAR_EXIT = FadeOutDown.duration(160).withTargetValues({ transform: [{ translateY: 5 }] });
const ICON_ENTER = ZoomIn.duration(220).easing(Easing.out(Easing.cubic));
const FLIGHT_EASING = Easing.bezier(0.45, 0, 0.2, 1);

type LineMode = "idle" | "sending" | "sent";
type NoticePosition = "inline" | "bar" | "collapsed";

function measureInWindow(view: ViewInstance | null): Promise<WindowRect | null> {
  return new Promise((resolve) => {
    if (!view) {
      resolve(null);
      return;
    }
    view.measureInWindow((x, y, width, height) => resolve(width > 0 ? { x, y, width, height } : null));
  });
}

function recipientLabel(t: MobileText["t"], recipients: SendRecipients, nameFor: (address: string) => string) {
  const name = nameFor(recipients.first);
  return recipients.more > 0 ? t("mobile.email.send.recipientsMore", { name, count: recipients.more }) : name;
}

function useSecondsLeft(endsAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [endsAt]);
  return endsAt === null ? 0 : Math.max(1, Math.ceil((endsAt - now) / 1000));
}

function UndoButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { t } = useText();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 14, bottom: 14, left: 10, right: 14 }}
      onPress={() => {
        void haptics.selection();
        onPress();
      }}
    >
      <Typography.Paragraph className="font-semibold text-accent-text" style={typeScale.caption}>
        {t("mobile.email.toast.undo")}
      </Typography.Paragraph>
    </Pressable>
  );
}

function NoticeLine({ notice, compact = false }: { notice: MailboxNotice; compact?: boolean }) {
  const reduced = useReducedMotion();
  const { t } = useText();
  const success = String(useThemeColor("success"));
  return (
    <Animated.View
      entering={reduced ? FadeIn.duration(150) : LINE_ENTER}
      exiting={reduced ? FadeOut.duration(150) : compact ? BAR_EXIT : LINE_EXIT}
      className="min-w-0 flex-row items-center gap-1.5"
    >
      <Check size={16} color={success} />
      <Typography.Paragraph
        className={compact ? "shrink text-foreground" : "shrink text-muted"}
        numberOfLines={1}
        style={typeScale.caption}
      >
        {notice.label}
      </Typography.Paragraph>
      {notice.undo ? <UndoButton label={t("mobile.email.toast.undo")} onPress={notice.undo} /> : null}
    </Animated.View>
  );
}

export function useMailboxNotice(mailbox: EmailMailbox, serverId: string, scroll: LargeTitleScroll, thread = false) {
  const notice = useMailboxState(mailbox, (state) => state.notice);
  const sending = useEmailSendStatus((state) => state.status?.serverId === serverId && state.status.kind === "sending");
  const focused = useIsFocused();
  const { scrolled, titleHeight } = scroll;
  const [position, setPosition] = useState<NoticePosition>("inline");
  const reduced = useReducedMotion();
  useAnimatedReaction<NoticePosition>(
    () => {
      const height = titleHeight.get();
      const offset = scrolled.get();
      if (height > 0 && offset > height - TITLE_BOTTOM_PADDING) return "collapsed";
      return offset > (thread ? Math.max(0, height - 36) : 12) ? "bar" : "inline";
    },
    (next, previous) => {
      if (next !== previous) scheduleOnRN(setPosition, next);
    },
  );
  useEffect(() => {
    if (focused && notice?.id && notice.label) AccessibilityInfo.announceForAccessibility(notice.label);
  }, [focused, notice?.label, notice?.id]);
  const compact = position !== "inline" || sending ? notice : null;
  const width = useColumnWidth();
  const inset = thread ? 124 : 78;
  const titleHeightInBar = isAndroid ? typeScale.barTitleAndroid.lineHeight : typeScale.barTitle.lineHeight;
  const offset = position === "collapsed" ? titleHeightInBar / 2 : 0;
  const headerTitle = useCallback(
    () => (
      <View
        pointerEvents={compact ? "box-none" : "none"}
        className="justify-center"
        style={{ width: Math.max(0, width - inset * 2), height: titleHeightInBar + typeScale.caption.lineHeight }}
      >
        <Animated.View
          collapsable={false}
          style={{
            height: typeScale.caption.lineHeight,
            transform: [{ translateY: offset }],
            transitionProperty: "transform",
            ...(reduced ? { transitionDuration: 0 } : SUBTITLE_TRANSITION),
          }}
        >
          {compact ? <NoticeLine key={compact.id} notice={compact} compact /> : null}
        </Animated.View>
      </View>
    ),
    [compact, width, inset, titleHeightInBar, offset, reduced],
  );
  return {
    inline: compact ? null : notice,
    headerTitle,
    subtitleHeight: compact ? typeScale.caption.lineHeight : 0,
  };
}

export function EmailSendLine({
  notice,
  serverId,
  fallback,
  nameFor = (address) => address,
}: {
  serverId: string;
  notice: MailboxNotice | null;
  fallback: ReactNode;
  nameFor?: (address: string) => string;
}) {
  const { t } = useText();
  const status = useEmailSendStatus((state) => (state.status?.serverId === serverId ? state.status : null));
  const flying = useEmailSendStatus((state) => state.flight !== null && state.flight.id === status?.id);
  const undo = useEmailSendStatus((state) => state.undo);
  const accent = String(useThemeColor("accent"));
  const success = String(useThemeColor("success"));
  const anchor = useRef<ViewInstance>(null);
  const focused = useIsFocused();
  const mode: LineMode = !status || (status.kind === "sending" && flying) ? "idle" : status.kind;
  const seconds = useSecondsLeft(status?.kind === "sending" ? status.endsAt : null);
  const recipients = status ? recipientLabel(t, status.recipients, nameFor) : "";

  useEffect(() => {
    if (!focused) return;
    return registerFlightTarget(serverId, async () => {
      const rect = await measureInWindow(anchor.current);
      if (!rect) return null;
      return { x: rect.x, y: rect.y + (rect.height - ICON_HEIGHT) / 2, width: ICON_WIDTH, height: ICON_HEIGHT };
    });
  }, [focused, serverId]);

  useEffect(() => {
    if (mode === "sending")
      AccessibilityInfo.announceForAccessibility(t("mobile.email.send.sending", { name: recipients }));
    if (mode === "sent") AccessibilityInfo.announceForAccessibility(t("mobile.email.send.sent", { name: recipients }));
  }, [mode, recipients, t]);

  return (
    <View ref={anchor} className="min-h-5 justify-center">
      {notice ? (
        <NoticeLine key={notice.id} notice={notice} />
      ) : mode === "idle" ? (
        <Animated.View key="idle" entering={LINE_ENTER} exiting={LINE_EXIT}>
          {fallback}
        </Animated.View>
      ) : mode === "sending" && status ? (
        <Animated.View
          key="sending"
          entering={LINE_ENTER}
          exiting={LINE_EXIT}
          className="flex-row items-center gap-1.5"
        >
          <Animated.View entering={ICON_ENTER}>
            <Mail size={16} color={accent} />
          </Animated.View>
          <Typography.Paragraph className="shrink text-muted" numberOfLines={1} style={typeScale.caption}>
            {t("mobile.email.send.sendingLine", { name: recipients, seconds })}
          </Typography.Paragraph>
          <UndoButton
            label={t("mobile.email.send.undoLabel", { name: recipients })}
            onPress={() => undo?.(status.id)}
          />
        </Animated.View>
      ) : (
        <Animated.View key="sent" entering={LINE_ENTER} exiting={LINE_EXIT} className="flex-row items-center gap-1.5">
          <Check size={16} color={success} />
          <Typography.Paragraph className="shrink text-muted" numberOfLines={1} style={typeScale.caption}>
            {t("mobile.email.send.sent", { name: recipients })}
          </Typography.Paragraph>
        </Animated.View>
      )}
    </View>
  );
}

function FlyingEnvelope({ flight, origin, to }: { flight: EmailSendFlight; origin: WindowRect; to: WindowRect }) {
  const colors = useEnvelopeColors();
  const [accent, accentText] = useCSSVariable(["--openbot-accent", "--openbot-accent-text"]);
  const progress = useSharedValue(0);
  const closed = useSharedValue(1);
  const from = flight.from;
  const start = { x: from.x - origin.x, y: from.y - origin.y, width: from.width, height: from.height };
  const end = { x: to.x - origin.x, y: to.y - origin.y, width: to.width, height: to.height };
  const middle = {
    x: start.x - 18,
    y: start.y - 70,
    width: start.width * 0.6,
    height: start.height * 0.6,
  };

  useEffect(() => {
    progress.set(
      withTiming(1, { duration: FLIGHT_MS, easing: FLIGHT_EASING }, (finished) => {
        if (finished) scheduleOnRN(landFlight, flight.id);
      }),
    );
  }, [flight.id, progress]);

  const frameStyle = useAnimatedStyle(() => {
    const t = progress.get();
    const steps = [0, 0.4, 1];
    return {
      left: interpolate(t, steps, [start.x, middle.x, end.x]),
      top: interpolate(t, steps, [start.y, middle.y, end.y]),
      width: interpolate(t, steps, [start.width, middle.width, end.width]),
      height: interpolate(t, steps, [start.height, middle.height, end.height]),
      borderRadius: interpolate(t, steps, [ENVELOPE_RADIUS, 12, 3]),
      backgroundColor: interpolateColor(t, [0.25, 0.85], [colors.paper, String(accent)]),
      transform: [{ rotate: `${interpolate(t, steps, [0, -8, 0])}deg` }],
    };
  });
  const addressStyle = useAnimatedStyle(() => ({ opacity: interpolate(progress.get(), [0, 0.3], [1, 0], "clamp") }));
  const flapTint = useAnimatedStyle(() => ({ opacity: interpolate(progress.get(), [0.25, 0.85], [0, 1], "clamp") }));

  return (
    <Animated.View style={[{ position: "absolute", overflow: "hidden" }, frameStyle]}>
      <Animated.View style={[{ position: "absolute", inset: 0 }, addressStyle]}>
        <EnvelopeAddress recipient={flight.recipient} subject={flight.subject} />
      </Animated.View>
      <EnvelopeFlap closed={closed} color={colors.flap} />
      <Animated.View style={[{ position: "absolute", inset: 0 }, flapTint]}>
        <EnvelopeFlap closed={closed} color={String(accentText)} />
      </Animated.View>
    </Animated.View>
  );
}

export function EmailSendFlightLayer({ serverId }: { serverId: string }) {
  const flight = useEmailSendStatus((state) => (state.flight?.serverId === serverId ? state.flight : null));
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const layer = useRef<ViewInstance>(null);
  const [route, setRoute] = useState<{ id: number; origin: WindowRect; to: WindowRect } | null>(null);

  useEffect(() => {
    if (!flight || !focused) return;
    if (reduced) {
      landFlight(flight.id);
      return;
    }
    let cancelled = false;
    void (async () => {
      const origin = await measureInWindow(layer.current);
      const to = await (flightTarget(serverId)?.() ?? Promise.resolve(null));
      if (cancelled) return;
      if (!origin || !to) landFlight(flight.id);
      else setRoute({ id: flight.id, origin, to });
    })();
    return () => {
      cancelled = true;
    };
  }, [flight, focused, reduced, serverId]);

  return (
    <View ref={layer} pointerEvents="none" className="absolute inset-0">
      {flight && route?.id === flight.id ? (
        <FlyingEnvelope flight={flight} origin={route.origin} to={route.to} />
      ) : null}
    </View>
  );
}
