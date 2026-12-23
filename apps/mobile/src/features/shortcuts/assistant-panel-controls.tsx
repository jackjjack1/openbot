import { avatarHeadColor } from "@openbot/brand/bloub-avatar";
import { Button, Spinner } from "heroui-native";
import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { useCSSVariable, useUniwind } from "uniwind";
import type { ComposerVoice } from "@/features/chat/components/composer-voice";
import { mixColor } from "@/features/settings/model/message-color";
import type { MobileAgent } from "@/features/workspace/model/workspace-types";
import { useReducedMotion } from "@/shared/lib/motion";
import { ArrowUp, Mic, MicOff, Phone, Square } from "@/shared/ui/icons";

export function usePanelColors(agent: MobileAgent | undefined) {
  const dark = useUniwind().theme === "dark";
  const black = String(useCSSVariable("--openbot-text-on-light"));
  const white = String(useCSSVariable("--openbot-text-on-accent"));
  const color = agent ? avatarHeadColor(agent.avatarSeed, agent.avatarHue, agent.avatarColor) : null;
  const tint = (base: string, share: number) => (color && mixColor(base, color, share)) ?? base;
  const base = dark ? black : white;
  const ink = dark ? white : black;
  const side = tint(base, dark ? 0.18 : 0.26);
  const center = tint(base, dark ? 0.08 : 0.12);
  return {
    ink,
    muted: tint(ink, 0.26),
    primary: tint(ink, dark ? 0.53 : 0.39),
    onPrimary: base,
    inset: tint(base, dark ? 0.12 : 0.16),
    secondary: tint(base, dark ? 0.25 : 0.32),
    toolInk: white,
    toolAccent: tint(white, 0.52),
    tool: { backgroundColor: tint(black, 0.1), borderColor: tint(black, 0.34), borderWidth: 1, borderRadius: 24 },
    surface: {
      borderRadius: 34,
      borderWidth: 1.5,
      borderColor: tint(base, dark ? 0.48 : 0.64),
      backgroundColor: center,
      experimental_backgroundImage: `linear-gradient(107deg, ${side}, ${center} 56%, ${side})`,
      boxShadow: color ? `0 4px 24px 2px ${color}38` : undefined,
    },
  };
}

export function PanelButton({
  label,
  children,
  onPress,
  disabled,
  style,
}: {
  label: string;
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  return (
    <Button
      isIconOnly
      variant="ghost"
      accessibilityLabel={label}
      onPress={onPress}
      isDisabled={disabled}
      style={[{ width: 44, height: 44, borderRadius: 22, padding: 0 }, style]}
    >
      {children}
    </Button>
  );
}

const waveform = [3, 6, 9, 4, 6, 16, 27, 17, 10, 19, 32, 24, 14, 9, 21, 13, 8, 5, 7, 13, 20, 10, 6, 12, 9, 5, 3]
  .map((height, index) => `M${index * 6 + 2} ${18 - height / 2}v${height}`)
  .join(" ");

export function PanelVoiceControls({
  voice,
  colors,
}: {
  voice: ComposerVoice;
  colors: ReturnType<typeof usePanelColors>;
}) {
  const { center, trailing, leading, level } = voice;
  const muted = center.glyph === "micOff";
  const reduced = useReducedMotion();
  const quiet = muted || center.busy;
  const bars = useAnimatedStyle(() => {
    const scaleY = quiet ? 0.1 : reduced ? 0.75 : 0.22 + 0.78 * Math.min(1, level.get() * 1.5);
    return { transform: [{ scaleY }] };
  });
  return (
    <View className="flex-row items-center gap-1" accessibilityRole="toolbar">
      <PanelButton
        label={center.label}
        disabled={!center.pressable}
        onPress={center.onPress}
        style={muted ? { backgroundColor: colors.secondary } : undefined}
      >
        {center.glyph === "spinner" ? (
          <Spinner size="sm" color={colors.ink} />
        ) : muted ? (
          <MicOff color={colors.ink} size={20} />
        ) : (
          <Mic color={colors.ink} size={20} />
        )}
      </PanelButton>
      <Animated.View style={[{ flex: 1, alignItems: "center" }, bars]} pointerEvents="none">
        <Svg width="100%" height={36} viewBox="0 0 160 36">
          <Path d={waveform} stroke={colors.primary} strokeWidth={3} strokeLinecap="round" />
        </Svg>
      </Animated.View>
      {trailing.enabled ? (
        <PanelButton label={trailing.label} onPress={trailing.onPress} style={{ backgroundColor: colors.primary }}>
          {trailing.icon === "send" ? (
            <ArrowUp size={22} color={colors.onPrimary} />
          ) : (
            <Square size={18} color={colors.onPrimary} />
          )}
        </PanelButton>
      ) : null}
      <PanelButton label={leading.label} onPress={leading.onPress} style={{ backgroundColor: colors.secondary }}>
        <Phone size={20} color={colors.ink} style={{ transform: [{ rotate: "135deg" }] }} />
      </PanelButton>
    </View>
  );
}
