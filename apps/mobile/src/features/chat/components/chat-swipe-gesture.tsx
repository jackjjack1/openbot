import { createContext, useContext } from "react";
import { ScrollView, type ScrollViewProps } from "react-native";
import { type Gesture, ScrollView as GestureScrollView } from "react-native-gesture-handler";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import { useFontScale } from "@/shared/lib/font-scale";

export type ChatSwipeGesture = ReturnType<typeof Gesture.Pan>;

export const ChatSwipeGestureContext = createContext<ChatSwipeGesture | null>(null);

const MESSAGE_TIME_WIDTH = 72;
export const MESSAGE_TIME_MAX_FONT_SCALE = 2.2;

export function useMessageTimeWidth(): number {
  const fontScale = useFontScale();
  return Math.ceil(MESSAGE_TIME_WIDTH * Math.min(Math.max(fontScale, 1), MESSAGE_TIME_MAX_FONT_SCALE));
}

export interface ChatTimeReveal {
  offset: SharedValue<number>;
  width: number;
  mount: () => void;
}

export const ChatTimeRevealContext = createContext<ChatTimeReveal | null>(null);

export const ChatTimesMountedContext = createContext(false);

export type AddChatNoHoldArea = (area: AnimatedRef) => () => void;

export const ChatNoHoldAreaContext = createContext<AddChatNoHoldArea | null>(null);

export function ChatHorizontalScrollView(props: ScrollViewProps) {
  const inList = useContext(ChatTimeRevealContext) !== null;
  return inList ? <GestureScrollView {...props} horizontal /> : <ScrollView {...props} horizontal />;
}
