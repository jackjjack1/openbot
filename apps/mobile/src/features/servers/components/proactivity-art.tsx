import type { FollowUpTopic } from "@openbot/contracts/follow-up-preferences";
import { Image } from "expo-image";
import proactivity from "@/assets/plush/proactivity.webp";
import deadlines from "@/assets/plush/proactivity-deadlines.webp";
import ideas from "@/assets/plush/proactivity-ideas.webp";
import nextSteps from "@/assets/plush/proactivity-next-steps.webp";
import replies from "@/assets/plush/proactivity-replies.webp";

const TOPIC_ART = {
  commitment: deadlines,
  waiting: replies,
  goal: nextSteps,
  idea: ideas,
} as const satisfies Record<FollowUpTopic, number>;

const TOPIC_SIZE = 32;

function PlushArt({ source, size }: { source: number; size: number }) {
  return (
    <Image
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      contentFit="contain"
      source={source}
      style={{ width: size, height: size }}
    />
  );
}

export function TopicArt({ topic }: { topic: FollowUpTopic }) {
  return <PlushArt source={TOPIC_ART[topic]} size={TOPIC_SIZE} />;
}

export function ProactivityArt({ size }: { size: number }) {
  return <PlushArt source={proactivity} size={size} />;
}
