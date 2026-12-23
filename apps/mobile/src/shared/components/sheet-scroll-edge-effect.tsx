import MaskedView from "@react-native-masked-view/masked-view";
import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { ProgressiveSheetBlur } from "@/shared/components/progressive-sheet-blur";
import { useEdgeMaskWidth } from "@/shared/lib/edge-mask-width";
import { isIOS } from "@/shared/lib/platform";

const FADE_STOPS = [
  { offset: 0, opacity: 1 },
  { offset: 0.24, opacity: 0.85 },
  { offset: 0.5, opacity: 0.5 },
  { offset: 0.72, opacity: 0.19 },
  { offset: 0.9, opacity: 0.028 },
  { offset: 1, opacity: 0 },
];
const BAR_COVER_OPACITY = 0.88;
const BAR_FADE_STEPS = 6;

interface AndroidBarCover {
  color?: string;
  height: number;
  statusBarHeight: number;
  barBottom: number;
}

function barCoverStops({ height, statusBarHeight, barBottom }: AndroidBarCover) {
  const fadeFrom = barBottom / height;
  const fade = Array.from({ length: BAR_FADE_STEPS + 1 }, (_, index) => {
    const progress = index / BAR_FADE_STEPS;
    return {
      offset: fadeFrom + progress * (1 - fadeFrom),
      opacity: BAR_COVER_OPACITY * (1 - progress * progress * (3 - 2 * progress)),
    };
  });
  const solid = statusBarHeight > 0 ? [{ offset: 0, opacity: 1 }] : [];
  return [...solid, { offset: statusBarHeight / height, opacity: 1 }, ...fade];
}

interface SheetScrollEdgeEffectProps {
  style: StyleProp<ViewStyle>;
  edge?: "top" | "bottom";
  surface?: "canvas" | "sheet";
  fadeStart?: number;
  androidBarCover?: AndroidBarCover;
}

export function SheetScrollEdgeEffect({
  style,
  edge = "top",
  surface = "canvas",
  fadeStart = 0,
  androidBarCover,
}: SheetScrollEdgeEffectProps) {
  const maskWidth = useEdgeMaskWidth();
  if (isIOS) return <ProgressiveSheetBlur style={style} edge={edge} surface={surface} fadeStart={fadeStart} />;

  const stops = androidBarCover ? barCoverStops(androidBarCover) : FADE_STOPS;
  return (
    <View pointerEvents="none" style={style}>
      <MaskedView
        style={{ flex: 1 }}
        maskElement={
          <Svg height="100%" width={maskWidth}>
            <Defs>
              <LinearGradient
                id="sheet-scroll-edge-mask"
                x1="0"
                x2="0"
                y1={edge === "top" ? "0" : "1"}
                y2={edge === "top" ? "1" : "0"}
              >
                {stops.map(({ offset, opacity }) => (
                  <Stop key={offset} offset={offset} stopColor="#000000" stopOpacity={opacity} />
                ))}
              </LinearGradient>
            </Defs>
            <Rect fill="url(#sheet-scroll-edge-mask)" height="100%" width={maskWidth} />
          </Svg>
        }
      >
        <View
          className={surface === "sheet" ? "flex-1 bg-sheet" : "flex-1 bg-background"}
          style={androidBarCover?.color ? { backgroundColor: androidBarCover.color } : undefined}
        />
      </MaskedView>
    </View>
  );
}
