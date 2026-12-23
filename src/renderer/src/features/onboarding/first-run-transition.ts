import { flush } from "solid-js";

export type FirstRunMotion = "step" | "open" | "answer" | "task";
type TransitionScope = (Document | HTMLElement) & { startViewTransition?: Document["startViewTransition"] };

export async function firstRunTransition(
  motion: FirstRunMotion,
  update: () => void | Promise<void>,
  scope: TransitionScope = document,
): Promise<void> {
  if (!scope.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    await update();
    return;
  }
  const transition = scope.startViewTransition({
    types: [motion],
    update: async () => {
      await update();
      flush();
    },
  });
  void transition.ready.catch(() => undefined);
  await transition.updateCallbackDone;
}
