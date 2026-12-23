import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

export function createDictationScreen(useScreen: () => void) {
  const screen = createRoot(document.createElement("div"));
  function Screen() {
    useScreen();
    return null;
  }
  flushSync(() => screen.render(createElement(Screen)));
  return { unmount: () => flushSync(() => screen.unmount()) };
}
