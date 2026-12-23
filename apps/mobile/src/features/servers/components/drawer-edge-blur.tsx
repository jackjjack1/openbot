import MaskedView from "@react-native-masked-view/masked-view";
import { BlurView } from "expo-blur";
import { memo, type RefObject, useId } from "react";
import { Dimensions, StyleSheet, useColorScheme, View, type ViewInstance } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { ANDROID_BLUR } from "@/shared/components/glass-capsule";
import { BLUR_LAYER_END_RATIOS, type BlurLayerCount, layerIntensity } from "@/shared/components/progressive-sheet-blur";
import { isIOS } from "@/shared/lib/platform";

export const DRAWER_EDGE_OVERLAP = 16;
const BLUR_LAYER_COUNT: BlurLayerCount = 2;
const BLUR_LAYER_ENDS = BLUR_LAYER_END_RATIOS[BLUR_LAYER_COUNT];
const BLUR_LAYER_INTENSITY = layerIntensity(BLUR_LAYER_COUNT);
const TINT_OPACITY = isIOS ? 0.7 : ANDROID_BLUR ? 0.8 : 0.94;
const MASK_WIDTH = Math.ceil(Math.max(Dimensions.get("screen").width, Dimensions.get("screen").height));
const FADE_STOPS = Array.from({ length: 17 }, (_, index) => {
  const progress = index / 16;
  return { progress, opacity: 1 - progress * progress * (3 - 2 * progress) };
});

export const DrawerEdgeBlur = memo(function DrawerEdgeBlur({
  edge,
  left,
  target,
  barHeight,
}: {
  edge: "top" | "bottom";
  left: number;
  target: RefObject<ViewInstance | null>;
  barHeight: number;
}) {
  const id = useId().replaceAll(":", "");
  const colorScheme = useColorScheme();
  if (barHeight <= 0) return null;
  const height = barHeight + DRAWER_EDGE_OVERLAP;
  const hold = Math.max(0, barHeight - DRAWER_EDGE_OVERLAP) / height;

  function fadeMask(maskId: string, end: number) {
    return (
      <Svg key={`${MASK_WIDTH}x${height}x${hold}`} width={MASK_WIDTH} height={height}>
        <Defs>
          <LinearGradient
            id={maskId}
            x1="0%"
            x2="0%"
            y1={edge === "top" ? "0%" : "100%"}
            y2={edge === "top" ? "100%" : "0%"}
          >
            {FADE_STOPS.map(({ progress, opacity }) => (
              <Stop
                key={progress}
                offset={hold + progress * end * (1 - hold)}
                stopColor="#000000"
                stopOpacity={opacity}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width={MASK_WIDTH} height={height} fill={`url(#${maskId})`} />
      </Svg>
    );
  }

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, left, position: "absolute", right: 0, [edge]: 0, zIndex: 10 }}
    >
      {isIOS
        ? BLUR_LAYER_ENDS.map((end, index) => (
            <MaskedView
              key={end}
              style={StyleSheet.absoluteFill}
              maskElement={fadeMask(`drawer-blur-${id}-${index}`, end)}
            >
              <BlurView
                tint="systemUltraThinMaterial"
                intensity={BLUR_LAYER_INTENSITY}
                style={StyleSheet.absoluteFill}
              />
            </MaskedView>
          ))
        : null}
      {!isIOS || colorScheme === "dark" ? (
        <MaskedView style={StyleSheet.absoluteFill} maskElement={fadeMask(`drawer-tint-${id}`, 1)}>
          {ANDROID_BLUR ? (
            <BlurView
              blurTarget={target}
              blurMethod="dimezisBlurViewSdk31Plus"
              intensity={40}
              tint={colorScheme === "dark" ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View className="flex-1 bg-sidebar" style={{ opacity: TINT_OPACITY }} />
        </MaskedView>
      ) : null}
    </View>
  );
});
