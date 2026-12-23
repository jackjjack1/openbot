import { Typography } from "heroui-native";
import { type PropsWithChildren, type ReactNode, useEffect } from "react";
import { Pressable, View } from "react-native";
import { GestureDetector, type PanGesture } from "react-native-gesture-handler";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { type SharedValue, useAnimatedStyle } from "react-native-reanimated";
import { type MenuAction, MenuView } from "@/shared/components/menu-view";
import { SWIPE_ACTION_WIDTH, useRowSwipe } from "@/shared/components/use-row-swipe";
import { useReducedMotion } from "@/shared/lib/motion";
import { END_X } from "@/shared/lib/text-direction";

interface SwipeLabel {
  label: string;
  icon: ReactNode;
  background: string;
  foreground: string;
}

interface SwipeAction extends SwipeLabel {
  accessibilityLabel?: string;
  accessibilityHint?: string;
  blocked?: boolean;
  onCommit: (withHaptic: boolean) => void;
}

interface SwipeMenu extends SwipeLabel {
  actions: MenuAction[];
  onAction: (id: string) => void;
  colorScheme: "light" | "dark";
}

type SwipeOptions = { action: SwipeAction; menu?: SwipeMenu } | { action?: SwipeAction; menu: SwipeMenu };

function SwipeActions({
  action,
  menu,
  swipe,
  translation,
  revealDistance,
}: SwipeOptions & {
  swipe: ReturnType<typeof useRowSwipe>;
  translation: SharedValue<number>;
  revealDistance: number;
}) {
  const reducedMotion = useReducedMotion();
  const { commitDistance, revealed } = swipe;
  const circleStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: reducedMotion
          ? 1
          : 0.65 + Math.min(1, Math.max(0, (-translation.get() * END_X) / commitDistance)) * 0.55,
      },
    ],
  }));
  const actionStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: END_X * Math.min(0, (translation.get() * END_X + revealDistance) / 2) }],
  }));
  const content = ({ label, background, foreground, icon }: SwipeLabel) => (
    <>
      <Animated.View
        pointerEvents="none"
        className="absolute size-16 rounded-full"
        style={[{ backgroundColor: background }, circleStyle]}
      />
      {icon}
      <Typography.Paragraph
        type="body-xs"
        weight="semibold"
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{ color: foreground }}
      >
        {label}
      </Typography.Paragraph>
    </>
  );

  return (
    <Animated.View
      className="flex-row items-center justify-around"
      style={[{ width: revealDistance }, actionStyle]}
      accessibilityElementsHidden={!revealed}
      importantForAccessibility={revealed ? "auto" : "no-hide-descendants"}
    >
      {menu ? (
        <MenuView
          colorScheme={menu.colorScheme}
          actions={menu.actions}
          onPressAction={(event) => {
            swipe.close();
            menu.onAction(event.nativeEvent.event);
          }}
        >
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={menu.label}
            className="size-16 items-center justify-center"
          >
            {content(menu)}
          </View>
        </MenuView>
      ) : null}
      {action ? (
        <Pressable
          accessibilityLabel={action.accessibilityLabel ?? action.label}
          accessibilityRole="button"
          accessibilityHint={action.accessibilityHint}
          className="size-16 items-center justify-center"
          onPress={() => swipe.commit()}
          style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
        >
          {content(action)}
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

export function SwipeActionRow({
  openingGesture,
  dragGesture,
  background,
  closeLabel,
  backSwipeWidth,
  dormant = false,
  children,
  ...options
}: PropsWithChildren<
  SwipeOptions & {
    openingGesture: PanGesture;
    dragGesture?: PanGesture;
    background: string;
    closeLabel: string;
    backSwipeWidth?: number;
    dormant?: boolean;
  }
>) {
  const { action, menu } = options;
  const revealDistance = action && menu ? SWIPE_ACTION_WIDTH * 2 : SWIPE_ACTION_WIDTH;
  const swipe = useRowSwipe(openingGesture, revealDistance, action?.onCommit, action?.blocked ?? false, dragGesture);
  const { revealed, close } = swipe;
  useEffect(() => {
    if (dormant && revealed) close();
  }, [dormant, revealed, close]);
  const renderActions = (_progress: SharedValue<number>, translation: SharedValue<number>) =>
    dormant ? null : (
      <SwipeActions {...options} swipe={swipe} translation={translation} revealDistance={revealDistance} />
    );

  return (
    <GestureDetector gesture={swipe.detectorGesture}>
      <ReanimatedSwipeable
        ref={swipe.swipeable}
        enabled={!dormant && !swipe.pending}
        containerStyle={{ backgroundColor: background, overflow: "hidden" }}
        childrenContainerStyle={{ backgroundColor: background }}
        friction={1}
        dragOffsetFromLeft={!revealed && END_X === 1 ? backSwipeWidth : undefined}
        dragOffsetFromRight={!revealed && END_X === -1 && backSwipeWidth ? -backSwipeWidth : undefined}
        overshootRight={END_X === 1}
        overshootLeft={END_X === -1}
        overshootFriction={1}
        rightThreshold={SWIPE_ACTION_WIDTH / 2}
        leftThreshold={SWIPE_ACTION_WIDTH / 2}
        simultaneousWith={swipe.gesture}
        requireToFail={swipe.swipeRequires}
        onSwipeableWillOpen={swipe.onWillOpen}
        onSwipeableWillClose={swipe.onWillClose}
        onSwipeableClose={swipe.onClose}
        renderRightActions={END_X === 1 ? renderActions : undefined}
        renderLeftActions={END_X === -1 ? renderActions : undefined}
      >
        <View
          pointerEvents={revealed ? "none" : "auto"}
          accessibilityElementsHidden={revealed}
          importantForAccessibility={revealed ? "no-hide-descendants" : "auto"}
        >
          {children}
        </View>
        {revealed ? (
          <Pressable
            className="absolute inset-0"
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={close}
          />
        ) : null}
      </ReanimatedSwipeable>
    </GestureDetector>
  );
}
