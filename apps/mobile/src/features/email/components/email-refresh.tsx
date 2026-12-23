import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import type { EmailRefresh } from "@/features/email/hooks/use-email-refresh";
import type { EmailMailbox } from "@/features/email/model/email-mailbox-store";
import { useReducedMotion } from "@/shared/lib/motion";
import { isAndroid, isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { Check, X } from "@/shared/ui/icons";

const STATUS_TICK_MS = 30_000;
const JUST_NOW_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), STATUS_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function EmailRefreshCaption({ refresh, mailbox }: { refresh: EmailRefresh; mailbox: EmailMailbox }) {
  const { t, format } = useText();
  const updatedAt = useMailboxState(mailbox, (state) => state.updatedAt);
  const now = useNow();
  const { pull, phase, armed } = refresh;
  const [hint, setHint] = useState<"pull" | "release" | "updating" | "failed" | null>(null);
  useAnimatedReaction<typeof hint>(
    () => {
      const current = phase.get();
      if (current === "updating" || current === "failed") return current;
      if (current !== "idle" || pull.get() < 0.1) return null;
      return armed.get() ? "release" : "pull";
    },
    (next, previous) => {
      if (next !== previous) scheduleOnRN(setHint, next);
    },
  );
  const updatedLine =
    updatedAt === null
      ? t("mobile.email.status.updating")
      : now - updatedAt < JUST_NOW_MS
        ? t("mobile.email.status.justNow")
        : now - updatedAt < HOUR_MS
          ? t("mobile.email.status.minutesAgo", { minutes: Math.floor((now - updatedAt) / JUST_NOW_MS) })
          : now - updatedAt < DAY_MS
            ? t("mobile.email.status.hoursAgo", { hours: Math.floor((now - updatedAt) / HOUR_MS) })
            : t("mobile.email.status.updated", {
                time: format.date(new Date(updatedAt), {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              });
  const label =
    hint === "failed"
      ? t("mobile.email.page.loadFailed")
      : hint === "updating"
        ? t("mobile.email.status.updating")
        : hint === "release"
          ? t("mobile.email.status.release")
          : hint === "pull"
            ? t("mobile.email.status.pull")
            : updatedLine;
  return (
    <Typography.Paragraph
      accessibilityLiveRegion="polite"
      className={hint === "failed" ? "text-danger-text" : hint === "release" ? "text-accent-text" : "text-muted"}
      numberOfLines={1}
      style={typeScale.caption}
    >
      {label}
    </Typography.Paragraph>
  );
}

const FLAP = "M1 2Q1 0 4 0H38Q41 0 41 2L23 14Q21 16 19 14Z";
const POCKET = "M0 2L20 15Q21 16 22 15L42 2V24Q42 29 37 29H5Q0 29 0 24Z";

export function EmailRefreshEnvelope({ refresh }: { refresh: EmailRefresh }) {
  const { pull, phase, titleOffset } = refresh;
  const [outcome, setOutcome] = useState<"updated" | "failed" | null>(null);
  const reduced = useReducedMotion();
  const [accent, paper, success, danger, successInk] = useThemeColor([
    "accent",
    "accent-foreground",
    "success",
    "danger",
    "success-foreground",
  ]);
  const wave = useSharedValue(0);
  const result = useSharedValue(0);
  const done = outcome !== null;

  useAnimatedReaction(
    () => phase.get(),
    (next, previous) => {
      if (next === "updating" && !reduced) {
        wave.set(withRepeat(withTiming(2 * Math.PI, { duration: 840, easing: Easing.linear }), -1));
      } else {
        cancelAnimation(wave);
        if (next === "idle" || reduced) wave.set(0);
      }
      if (next === "updated" || next === "failed") scheduleOnRN(setOutcome, next);
      else if (previous === "updated" || previous === "failed") scheduleOnRN(setOutcome, null);
    },
  );
  useEffect(() => {
    result.set(done ? withTiming(1, { duration: reduced ? 0 : 360, easing: Easing.linear }) : 0);
  }, [done, reduced, result]);

  const open = useDerivedValue(() => {
    if (reduced) return done ? 0 : 1;
    const flap = interpolate(pull.get(), [0.12, 0.77], [0, 1], Extrapolation.CLAMP);
    return flap * interpolate(result.get(), [0.42, 1], [1, 0], Extrapolation.CLAMP);
  });
  const position = useAnimatedStyle(() => {
    const top = titleOffset.get();
    const visible = isIOS ? (top - 12) / 32 : 1 + top / 24;
    return {
      opacity: Math.min(1, pull.get() * 3, Math.max(0, visible)),
      transform: [
        { translateY: isIOS ? top / 2 : top },
        { scale: (isAndroid ? 0.91 : 1) * (reduced ? 1 : 0.68 + 0.32 * pull.get()) },
        { rotate: reduced ? "0deg" : `${-5 * (1 - open.get())}deg` },
      ],
    };
  });
  const flapStyle = useAnimatedStyle(() => {
    const fold = Math.cos(open.get() * Math.PI);
    return { zIndex: fold < 0 ? 0 : 3, transform: [{ scaleY: fold }] };
  });
  const letterStyle = useAnimatedStyle(() => {
    const rise = reduced ? 1 : interpolate(pull.get(), [0.45, 1], [0, 1], Extrapolation.CLAMP);
    const tuck = interpolate(result.get(), [0.24, 0.68], [1, 0], Extrapolation.CLAMP);
    return { transform: [{ translateY: -rise * tuck * (13 + 6 * Math.sin(wave.get())) }] };
  });
  const markStyle = useAnimatedStyle(() => ({
    transform: [{ scale: Math.min(1, result.get() * 2.5) }],
  }));
  const burstStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, result.get() * 1.7),
    transform: [{ scale: 0.5 + result.get() }],
  }));
  const Mark = outcome === "failed" ? X : Check;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { position: "absolute", width: 42, height: 29, backgroundColor: accent, borderRadius: 5 },
        isIOS ? { left: "50%", marginLeft: -21, top: -12 } : { end: 24, top: 22 },
        position,
      ]}
    >
      <Animated.View style={[{ position: "absolute", transformOrigin: "top" }, flapStyle]}>
        <Svg width={42} height={15}>
          <Path d={FLAP} fill={accent} />
          <Path d={FLAP} fill={paper} opacity={0.46} />
        </Svg>
      </Animated.View>
      <Animated.View
        style={[
          { position: "absolute", left: 5, width: 32, height: 27, borderRadius: 3, backgroundColor: paper, zIndex: 1 },
          letterStyle,
        ]}
      >
        <Svg width={32} height={15}>
          <Path d="M6 6H23M6 11H18" stroke={accent} strokeWidth={1.8} opacity={0.55} strokeLinecap="round" />
        </Svg>
      </Animated.View>
      <View style={{ zIndex: 2 }}>
        <Svg width={42} height={29}>
          <Defs>
            <LinearGradient id="pocket" x1="0" y1="0" x2="0.5" y2="1">
              <Stop offset="0" stopColor={paper} stopOpacity={0.5} />
              <Stop offset="1" stopColor={paper} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={POCKET} fill={accent} />
          <Path d={POCKET} fill="url(#pocket)" />
          <Path d="M2 26L15 14M40 26L27 14" stroke={paper} opacity={0.65} />
        </Svg>
      </View>
      {outcome === "updated" && !reduced ? (
        <Animated.View style={[{ position: "absolute", left: 3, top: -13, zIndex: 4 }, burstStyle]}>
          <Svg width={72} height={64}>
            {Array.from({ length: 8 }, (_, index) => {
              const angle = (index * Math.PI) / 4;
              return (
                <Circle
                  key={angle}
                  cx={36 + 32 * Math.cos(angle)}
                  cy={32 + 28 * Math.sin(angle)}
                  r={1.6}
                  fill={index % 2 ? paper : accent}
                />
              );
            })}
          </Svg>
        </Animated.View>
      ) : null}
      {done ? (
        <Animated.View
          className="absolute items-center justify-center rounded-full"
          style={[
            {
              right: -7,
              bottom: -3,
              width: 20,
              height: 20,
              backgroundColor: outcome === "failed" ? danger : success,
              zIndex: 4,
            },
            markStyle,
          ]}
        >
          <Mark size={14} color={outcome === "failed" ? paper : successInk} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
