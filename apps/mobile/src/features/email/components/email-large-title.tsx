import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from "react-native-reanimated";
import type { LargeTitleScroll } from "@/shared/components/large-title";
import { haptics } from "@/shared/lib/haptics";
import { useReducedMotion } from "@/shared/lib/motion";
import { isAndroid, isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { ChevronDown } from "@/shared/ui/icons";

export const TITLE_BOTTOM_PADDING = isAndroid ? 16 : 10;
const TITLE_FADE = 24;

function useTitleFade(scroll: LargeTitleScroll) {
  const reduced = useReducedMotion();
  const { scrolled, titleHeight } = scroll;
  return useAnimatedStyle(() => {
    const height = titleHeight.get();
    const opacity =
      height > 0
        ? interpolate(
            scrolled.get(),
            [height - TITLE_BOTTOM_PADDING - TITLE_FADE, height - TITLE_BOTTOM_PADDING],
            [1, 0],
            Extrapolation.CLAMP,
          )
        : 1;
    if (!isIOS || reduced) return { opacity, transform: [{ scale: 1 }] };
    return {
      opacity,
      transform: [{ scale: interpolate(scrolled.get(), [-160, 0], [1.08, 1], Extrapolation.CLAMP) }],
    };
  });
}

export function EmailPlaceTitle({
  scroll,
  title,
  caption,
  accessibilityLabel,
  onPress,
  onRefresh,
}: {
  scroll: LargeTitleScroll;
  title: string;
  caption?: ReactNode;
  accessibilityLabel: string;
  onPress?: () => void;
  onRefresh?: () => void;
}) {
  const { t } = useText();
  const accent = String(useThemeColor("accent"));
  const titleStyle = useTitleFade(scroll);
  const heading = (
    <View className="min-w-0 flex-row items-center gap-1.5">
      <Typography.Heading
        className="shrink font-bold"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
        style={isAndroid ? typeScale.largeTitleAndroid : typeScale.largeTitle}
      >
        {title}
      </Typography.Heading>
      {onPress ? <ChevronDown size={22} color={accent} /> : null}
    </View>
  );
  return (
    <View
      className={isAndroid ? "px-5 pt-2" : "px-5"}
      style={{ paddingBottom: TITLE_BOTTOM_PADDING }}
      onLayout={(event) => scroll.titleHeight.set(event.nativeEvent.layout.height)}
    >
      {typeof caption === "string" ? (
        <Typography.Paragraph className="text-muted" numberOfLines={1} style={typeScale.caption}>
          {caption}
        </Typography.Paragraph>
      ) : (
        caption
      )}
      <Animated.View style={[{ transformOrigin: "left center" }, titleStyle]}>
        {onPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityActions={
              onRefresh ? [{ name: "refresh", label: t("mobile.email.status.refresh") }] : undefined
            }
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "refresh") onRefresh?.();
            }}
            className="self-start"
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            onPress={() => {
              void haptics.selection();
              onPress();
            }}
          >
            {heading}
          </Pressable>
        ) : (
          <View accessible accessibilityRole="header" accessibilityLabel={accessibilityLabel}>
            {heading}
          </View>
        )}
      </Animated.View>
    </View>
  );
}

export function EmailThreadHeading({
  scroll,
  title,
  children,
}: {
  scroll: LargeTitleScroll;
  title: string;
  children?: ReactNode;
}) {
  const titleStyle = useTitleFade(scroll);
  return (
    <View
      className={isAndroid ? "gap-2 px-5 pt-2" : "gap-2 px-5"}
      style={{ paddingBottom: TITLE_BOTTOM_PADDING }}
      onLayout={(event) => scroll.titleHeight.set(event.nativeEvent.layout.height)}
    >
      <Animated.View style={titleStyle}>
        <Typography.Heading accessibilityRole="header" className="font-bold" selectable style={typeScale.taskHeading}>
          {title}
        </Typography.Heading>
      </Animated.View>
      {children}
    </View>
  );
}
