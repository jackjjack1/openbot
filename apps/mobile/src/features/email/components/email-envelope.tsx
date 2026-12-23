import { Typography } from "heroui-native";
import { View } from "react-native";
import Animated, { interpolate, type SharedValue, useAnimatedStyle } from "react-native-reanimated";
import Svg, { Polygon } from "react-native-svg";
import { useCSSVariable } from "uniwind";
import { SenderAvatar } from "@/features/email/components/email-marks";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";

export const ENVELOPE_WIDTH = 248;
export const ENVELOPE_HEIGHT = 150;
export const ENVELOPE_RADIUS = 18;
const FLAP_HEIGHT = ENVELOPE_HEIGHT * 0.56;

export function useEnvelopeColors() {
  const [paper, flap] = useCSSVariable(["--openbot-bg-grouped", "--openbot-border-grouped"]);
  return { paper: String(paper), flap: String(flap) };
}

export function EnvelopeFlap({ closed, color }: { closed: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => ({
    transform: [{ perspective: 700 }, { rotateX: `${interpolate(closed.get(), [0, 1], [180, 0])}deg` }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, right: 0, top: 0, height: FLAP_HEIGHT, transformOrigin: "top" }, style]}
    >
      <Svg width="100%" height="100%" viewBox="0 0 100 56" preserveAspectRatio="none">
        <Polygon points="0,0 100,0 50,56" fill={color} />
      </Svg>
    </Animated.View>
  );
}

export function EnvelopeAddress({ recipient, subject }: { recipient: string; subject: string }) {
  const { t } = useText();
  return (
    <View className="absolute right-0 bottom-0 left-0 flex-row items-center gap-2.5 px-4" style={{ height: "48%" }}>
      <SenderAvatar person={{ name: "", address: recipient }} size={34} />
      <View className="min-w-0 flex-1">
        <Typography.Paragraph className="text-muted" numberOfLines={1} style={typeScale.caption}>
          {t("mobile.emailCompose.envelopeTo", { name: recipient })}
        </Typography.Paragraph>
        <Typography.Paragraph className="font-semibold" numberOfLines={1}>
          {subject || t("mobile.emailCompose.envelopeNoSubject")}
        </Typography.Paragraph>
      </View>
    </View>
  );
}
