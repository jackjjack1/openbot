import type { NativeStackNavigationProp } from "expo-router/native-stack";
import { type ParamListBase, useNavigation } from "expo-router/react-navigation";
import { useEffect, useRef, useState } from "react";
import { Keyboard, TextInput, type TextInputInstance } from "react-native";
import { isIOS } from "@/shared/lib/platform";

type StackNavigation = NativeStackNavigationProp<ParamListBase>;

export interface OpenFocusTarget {
  input: TextInputInstance;
  caret: number | null;
}

const SHEET_OPEN_LIMIT_MS = 700;
const FOCUS_CHECK_MS = 350;
const FOCUS_TRIES = 4;

export function useSheetOpened(): boolean {
  const navigation = useNavigation<StackNavigation>();
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const open = () => setOpened(true);
    const sheet = navigation.getParent<StackNavigation | undefined>() ?? navigation;
    const stopListening = sheet.addListener("transitionEnd", (event) => {
      if (!event.data.closing) open();
    });
    const limit = setTimeout(open, SHEET_OPEN_LIMIT_MS);
    return () => {
      clearTimeout(limit);
      stopListening();
    };
  }, [navigation]);
  return opened;
}

function focusTarget(target: OpenFocusTarget, refocus: boolean): void {
  if (refocus && target.input.isFocused()) target.input.blur();
  target.input.focus();
  if (target.caret !== null) target.input.setSelection(target.caret, target.caret);
}

export function useOpenFocus(opened: boolean, field: () => OpenFocusTarget | null): void {
  const fieldRef = useRef(field);
  fieldRef.current = field;
  useEffect(() => {
    if (!opened) return;
    let keyboardShown = false;
    let tries = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const shown = Keyboard.addListener(isIOS ? "keyboardWillShow" : "keyboardDidShow", () => {
      keyboardShown = true;
    });
    const attempt = () => {
      const target = fieldRef.current();
      const focused = TextInput.State.currentlyFocusedInput();
      const userFocusedOther = Boolean(focused) && focused !== target?.input;
      if (!target || keyboardShown || userFocusedOther || tries >= FOCUS_TRIES) return;
      focusTarget(target, !isIOS || tries > 0);
      tries += 1;
      retry = setTimeout(attempt, FOCUS_CHECK_MS);
    };
    attempt();
    return () => {
      clearTimeout(retry);
      shown.remove();
    };
  }, [opened]);
}
