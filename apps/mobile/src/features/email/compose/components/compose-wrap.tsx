import { useEffect, useRef } from "react";
import { View, type ViewInstance } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useCSSVariable } from "uniwind";
import {
  ENVELOPE_HEIGHT,
  ENVELOPE_RADIUS,
  ENVELOPE_WIDTH,
  EnvelopeAddress,
  EnvelopeFlap,
  useEnvelopeColors,
} from "@/features/email/components/email-envelope";
import type { WindowRect } from "@/features/email/model/send-status";

const COVER_MS = 200;
const ENVELOPE_DELAY_MS = 60;
const ENVELOPE_MS = 260;
const FLAP_DELAY_MS = 300;
const FLAP_MS = 280;
const PRESS_MS = 60;
const PRESSED_SCALE = 0.96;
const WRAP_MS = FLAP_DELAY_MS + FLAP_MS + PRESS_MS * 2;
const MEASURE_LIMIT_MS = 150;
const LIFT_OFFSET = -24;

function measureEnvelope(view: ViewInstance | null, answer: (rect: WindowRect | null) => void): void {
  if (!view) {
    answer(null);
    return;
  }
  view.measureInWindow((x, y, width, height) => answer(width > 0 && height > 0 ? { x, y, width, height } : null));
}

export function ComposeWrap({
  recipient,
  subject,
  handedOver,
  onWrapped,
}: {
  recipient: string;
  subject: string;
  handedOver: boolean;
  onWrapped: (rect: WindowRect | null) => void;
}) {
  const sheet = String(useCSSVariable("--openbot-bg-sheet"));
  const colors = useEnvelopeColors();
  const envelope = useRef<ViewInstance>(null);
  const cover = useSharedValue(0);
  const shown = useSharedValue(0);
  const closed = useSharedValue(0);
  const squash = useSharedValue(1);
  const latest = useRef(onWrapped);
  latest.current = onWrapped;

  useEffect(() => {
    cover.set(withTiming(1, { duration: COVER_MS, easing: Easing.out(Easing.cubic) }));
    shown.set(
      withDelay(ENVELOPE_DELAY_MS, withTiming(1, { duration: ENVELOPE_MS, easing: Easing.out(Easing.back(1.6)) })),
    );
    closed.set(withDelay(FLAP_DELAY_MS, withTiming(1, { duration: FLAP_MS, easing: Easing.bezier(0.55, 0, 0.3, 1) })));
    squash.set(
      withDelay(
        FLAP_DELAY_MS + FLAP_MS,
        withSequence(
          withTiming(PRESSED_SCALE, { duration: PRESS_MS, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: PRESS_MS, easing: Easing.out(Easing.quad) }),
        ),
      ),
    );
    let handed = false;
    let measureLimit: ReturnType<typeof setTimeout> | undefined;
    const handOver = (rect: WindowRect | null) => {
      if (handed) return;
      handed = true;
      clearTimeout(measureLimit);
      latest.current(rect);
    };
    const wrapDone = setTimeout(() => {
      measureLimit = setTimeout(() => handOver(null), MEASURE_LIMIT_MS);
      measureEnvelope(envelope.current, handOver);
    }, WRAP_MS);
    return () => {
      handed = true;
      clearTimeout(wrapDone);
      clearTimeout(measureLimit);
    };
  }, [closed, cover, shown, squash]);

  const coverStyle = useAnimatedStyle(() => ({ opacity: cover.get() }));
  const envelopeStyle = useAnimatedStyle(() => ({
    opacity: handedOver ? withTiming(0, { duration: 120 }) : Math.min(1, shown.get()),
    transform: [{ scale: 0.9 + shown.get() * 0.1 }, { scaleY: squash.get() }],
  }));

  return (
    <View pointerEvents="auto" className="absolute inset-0 items-center justify-center">
      <Animated.View className="absolute inset-0" style={[{ backgroundColor: sheet }, coverStyle]} />
      <Animated.View
        ref={envelope}
        collapsable={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          {
            width: ENVELOPE_WIDTH,
            height: ENVELOPE_HEIGHT,
            borderRadius: ENVELOPE_RADIUS,
            backgroundColor: colors.paper,
            overflow: "hidden",
            marginTop: LIFT_OFFSET,
          },
          envelopeStyle,
        ]}
      >
        <EnvelopeAddress recipient={recipient} subject={subject} />
        <EnvelopeFlap closed={closed} color={colors.flap} />
      </Animated.View>
    </View>
  );
}
