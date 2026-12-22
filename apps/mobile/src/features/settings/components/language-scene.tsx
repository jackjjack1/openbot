import type { TranslatedLocale } from "@openbot/i18n/mobile";
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { LANGUAGE_SCENE_ART, type SceneLayer } from "@/features/settings/model/language-scene-art";
import {
  SCENE_BLEED_LIMIT,
  SCENE_HEIGHT_SHARE,
  type ScenePlace,
  sceneFrame,
  scenePose,
} from "@/features/settings/model/language-scene-motion";
import { useReducedMotion } from "@/shared/lib/motion";

export interface LanguageStage {
  width: number;
  height: number;
}

const CLOCK_SECONDS = 3600;
const REDUCED_SECONDS = 6;
const FADE_MS = 420;
const LEAVE_EASING = Easing.bezier(0.5, 0, 0.9, 0.4);
const SHOW_EASING = Easing.out(Easing.quad);
const STAGE_HEIGHT_SHARE = 0.65;

export function languageStage(width: number, height: number): LanguageStage {
  return { width, height: Math.min(width * SCENE_HEIGHT_SHARE, height * STAGE_HEIGHT_SHARE) };
}

function sceneWidth(stage: LanguageStage): number {
  return Math.min(stage.width, stage.height / SCENE_HEIGHT_SHARE);
}

function ActorFrame({
  source,
  index,
  layer,
  phase,
  clock,
  onReady,
}: {
  source: number;
  index: number;
  layer: SceneLayer;
  phase: number;
  clock: SharedValue<number>;
  onReady: () => void;
}) {
  const { beat, frames } = layer;
  const frameCount = frames.length;
  const reported = useRef(false);
  const report = () => {
    if (reported.current) return;
    reported.current = true;
    onReady();
  };
  const style = useAnimatedStyle(() => ({
    opacity: sceneFrame(beat, frameCount, phase, clock.get()) === index ? 1 : 0,
  }));
  return (
    <Animated.View style={[{ position: "absolute", inset: 0 }, style]}>
      <Image source={source} style={{ flex: 1 }} contentFit="fill" onLoad={report} onError={report} />
    </Animated.View>
  );
}

function Actor({
  layer,
  place,
  clock,
  sceneWidth,
  bleed,
  onReady,
}: {
  layer: SceneLayer;
  place: ScenePlace;
  clock: SharedValue<number>;
  sceneWidth: number;
  bleed: number;
  onReady: () => void;
}) {
  const { motion, box, delay, frames } = layer;
  const style = useAnimatedStyle(() => {
    const pose = scenePose(motion, box, place, delay, bleed, clock.get());
    return {
      opacity: pose.opacity,
      transform: [
        { translateX: pose.left * sceneWidth },
        { translateY: -pose.bottom * sceneWidth },
        { rotate: `${pose.tilt}deg` },
        { scaleX: pose.scale * pose.facing },
        { scaleY: pose.scale },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        { position: "absolute", left: 0, bottom: 0, width: box.width * sceneWidth, height: box.height * sceneWidth },
        style,
      ]}
    >
      {frames.map((source, index) => (
        <ActorFrame
          key={source}
          source={source}
          index={index}
          layer={layer}
          phase={place.phase}
          clock={clock}
          onReady={onReady}
        />
      ))}
    </Animated.View>
  );
}

function pictureCount(layers: readonly SceneLayer[]): number {
  return layers.reduce((count, layer) => count + layer.frames.length * layer.places.length, 0);
}

function Scene({
  locale,
  stage,
  leaving,
  onLeft,
}: {
  locale: TranslatedLocale;
  stage: LanguageStage;
  leaving: boolean;
  onLeft: () => void;
}) {
  const reduced = useReducedMotion();
  const layers = LANGUAGE_SCENE_ART[locale];
  const width = sceneWidth(stage);
  const bleed = Math.min((stage.width / width - 1) / 2, SCENE_BLEED_LIMIT);
  const left = useRef(onLeft);
  left.current = onLeft;
  const waiting = useRef(pictureCount(layers));
  const [ready, setReady] = useState(false);
  const clock = useSharedValue(0);
  const shown = useSharedValue(0);

  useEffect(() => {
    if (!ready) return;
    if (reduced) {
      clock.set(REDUCED_SECONDS);
      return;
    }
    clock.set(0);
    clock.set(
      withRepeat(withTiming(CLOCK_SECONDS, { duration: CLOCK_SECONDS * 1000, easing: Easing.linear }), -1, false),
    );
    return () => cancelAnimation(clock);
  }, [clock, ready, reduced]);

  useEffect(() => {
    if (leaving) {
      const finish = () => left.current();
      shown.set(
        withTiming(0, { duration: FADE_MS, easing: LEAVE_EASING, reduceMotion: ReduceMotion.Never }, (finished) => {
          if (finished) scheduleOnRN(finish);
        }),
      );
    } else if (ready) {
      shown.set(withTiming(1, { duration: FADE_MS, easing: SHOW_EASING, reduceMotion: ReduceMotion.Never }));
    }
  }, [leaving, ready, shown]);

  const sinks = leaving && !reduced;
  const style = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateY: sinks ? (1 - shown.get()) * stage.height : 0 }],
  }));
  const onReady = () => {
    waiting.current -= 1;
    if (waiting.current === 0) setReady(true);
  };

  return (
    <Animated.View
      style={[{ flex: 1, width: width * (1 + bleed * 2), alignSelf: "center", overflow: "hidden" }, style]}
    >
      {layers.map((layer) =>
        layer.places.map((place) => (
          <View
            key={`${layer.frames[0]}:${layer.box.left}:${place.x}:${place.phase}`}
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: width * bleed,
              width,
              opacity: reduced && layer.motion.kind === "fall" ? 0 : 1,
            }}
          >
            <Actor layer={layer} place={place} clock={clock} sceneWidth={width} bleed={bleed} onReady={onReady} />
          </View>
        )),
      )}
    </Animated.View>
  );
}

export function LanguageScene({ locale, stage }: { locale: TranslatedLocale; stage: LanguageStage }) {
  const [shown, setShown] = useState(locale);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: stage.height, direction: "ltr" }}
    >
      {stage.width > 0 ? (
        <Scene key={shown} locale={shown} stage={stage} leaving={shown !== locale} onLeft={() => setShown(locale)} />
      ) : null}
    </View>
  );
}
