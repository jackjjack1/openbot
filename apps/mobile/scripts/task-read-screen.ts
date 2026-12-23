import { QueryClientProvider } from "@tanstack/react-query";
import { type ComponentType, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { queryClient } from "../src/shared/lib/query-client";

export function createTaskReadScreen(Home: ComponentType, Threads: ComponentType) {
  const screen = createRoot(document.createElement("div"));
  function render(showThreads = true) {
    flushSync(() =>
      screen.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(Home),
          showThreads ? createElement(Threads) : null,
        ),
      ),
    );
  }
  return { render, unmount: () => screen.unmount() };
}
