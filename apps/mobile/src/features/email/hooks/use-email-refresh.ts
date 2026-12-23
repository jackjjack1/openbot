import { useCallback, useMemo, useRef } from "react";
import { GestureStateManager, type PanGestureConfig, usePanGesture } from "react-native-gesture-handler";
import {
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useComposedEventHandler,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { EmailRefreshResult } from "@/features/email/model/email-mailbox-store";
import type { LargeTitleScroll } from "@/shared/components/large-title";
import { haptics } from "@/shared/lib/haptics";
import { useReducedMotion } from "@/shared/lib/motion";
import { isAndroid, isIOS } from "@/shared/lib/platform";
import { updatePull } from "@/shared/lib/pull-haptics";

const IOS_PULL = 82;
const IOS_HOLD = 68;
const ANDROID_PULL = 98;
const RESULT_MS = 370;

export function useEmailRefresh(
  scroll: LargeTitleScroll,
  enabled: boolean,
  refresh: () => Promise<EmailRefreshResult>,
) {
  const reduced = useReducedMotion();
  const { scrolled } = scroll;
  const phase = useSharedValue<"idle" | "updating" | EmailRefreshResult>("idle");
  const active = useRef(false);
  const pull = useSharedValue(0);
  const armed = useSharedValue(false);
  const hold = useSharedValue(0);
  const shift = useSharedValue(0);

  const start = useCallback(
    async (fromPull = false) => {
      if (active.current || !enabled) return;
      if (!fromPull) {
        if (phase.get() !== "idle") return;
        phase.set("updating");
        armed.set(false);
        pull.set(1);
        if (isIOS) hold.set(withTiming(IOS_HOLD, { duration: reduced ? 0 : 160 }));
        void haptics.impact("light");
      }
      active.current = true;
      try {
        phase.set(await refresh());
      } catch {
        phase.set("failed");
      } finally {
        active.current = false;
      }
    },
    [enabled, refresh, reduced, phase, armed, pull, hold],
  );

  useAnimatedReaction(
    () => phase.get(),
    (next, previous) => {
      if (next === previous || next === "idle" || next === "updating") return;
      const delay = next === "superseded" ? 0 : RESULT_MS;
      const duration = reduced ? 0 : 200;
      if (isIOS) hold.set(withDelay(delay, withTiming(0, { duration }), ReduceMotion.Never));
      pull.set(
        withDelay(
          delay,
          withTiming(0, { duration }, (finished) => {
            if (finished) phase.set("idle");
          }),
          ReduceMotion.Never,
        ),
      );
    },
  );

  const release = useCallback(
    (progress: number, canceled: boolean) => {
      "worklet";
      if (phase.get() !== "idle") return;
      const shouldRefresh = !canceled && enabled && updatePull(pull, armed, progress);
      armed.set(false);
      if (shouldRefresh) {
        phase.set("updating");
        pull.set(1);
        if (isIOS) hold.set(IOS_HOLD);
        scheduleOnRN(start, true);
      } else if (pull.get() > 0) {
        pull.set(withTiming(0, { duration: reduced ? 0 : 160 }));
      }
    },
    [enabled, hold, phase, armed, pull, reduced, start],
  );

  const rest = scroll.ownsInset ? 0 : -scroll.headerHeight;
  const drag = useAnimatedScrollHandler<{ dragging: boolean }>({
    onBeginDrag: (_, context) => {
      context.dragging = enabled && phase.get() === "idle";
    },
    onScroll: (event, context) => {
      if (!context.dragging || phase.get() !== "idle") return;
      const distance = rest - event.contentOffset.y;
      if (distance > 0 || pull.get() > 0) updatePull(pull, armed, distance / IOS_PULL);
    },
    onEndDrag: (event, context) => {
      if (context.dragging) release((rest - event.contentOffset.y) / IOS_PULL, false);
      context.dragging = false;
    },
  });
  const onScroll = useComposedEventHandler([scroll.onScroll, isIOS ? drag : null]);

  const config = useMemo<PanGestureConfig>(
    () => ({
      enabled: isAndroid && enabled,
      activeOffsetY: 9,
      failOffsetX: [-10, 10],
      failOffsetY: -8,
      maxPointers: 1,
      onTouchesDown: (event) => {
        "worklet";
        if (scrolled.get() > 0 || phase.get() !== "idle") GestureStateManager.fail(event.handlerTag);
      },
      onUpdate: (event) => {
        "worklet";
        if (phase.get() !== "idle") return;
        updatePull(pull, armed, event.translationY / ANDROID_PULL);
        if (!reduced) shift.set(12 * pull.get());
      },
      onDeactivate: (event) => {
        "worklet";
        shift.set(withTiming(0, { duration: reduced ? 0 : 160 }));
        release(event.translationY / ANDROID_PULL, event.canceled);
      },
    }),
    [enabled, phase, armed, pull, reduced, release, scrolled, shift],
  );
  const gesture = usePanGesture(config);

  const translation = useDerivedValue(() => {
    if (isAndroid) return shift.get();
    const held = hold.get();
    return held > 0 ? Math.max(0, held + Math.min(0, scrolled.get())) : 0;
  });
  const titleOffset = useDerivedValue(() => (pull.get() > 0 ? translation.get() - scrolled.get() : 0));
  const listStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translation.get() }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    paddingEnd: isAndroid && pull.get() > 0 ? 62 : 0,
  }));
  return {
    gesture,
    onScroll: isIOS ? onScroll : scroll.onScroll,
    listStyle,
    titleStyle,
    start,
    phase,
    pull,
    titleOffset,
    armed,
    active,
  };
}

export type EmailRefresh = ReturnType<typeof useEmailRefresh>;
