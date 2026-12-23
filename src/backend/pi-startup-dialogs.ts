import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { piExtensionFolders } from "./pi-extension-folders";
import { providerCall } from "./provider-client-effects";

const folders = piExtensionFolders("openbot-pi-dialogs-");
const STARTUP_DIALOG_LIMIT = 100;

const GUARD = `const CANCELLED = { select: undefined, confirm: false, input: undefined, editor: undefined };

export default function (pi) {
  let left = ${STARTUP_DIALOG_LIMIT};
  const cannotBeAnswered = () => process.stdin.listenerCount("data") === 0 && left-- > 0;
  pi.on("session_start", (_event, { ui }) => {
    for (const [method, cancelled] of Object.entries(CANCELLED)) {
      const ask = ui[method];
      ui[method] = (...args) => (cannotBeAnswered() ? Promise.resolve(cancelled) : ask(...args));
    }
  });
}
`;

export const writePiStartupDialogGuard = Effect.fn("PiStartupDialogs.writeGuard")(function* (folder: string) {
  const path = join(folder, "startup-dialogs.mjs");
  yield* providerCall(() => writeFile(path, GUARD, { mode: 0o600 }));
  return path;
});

export const scopedPiStartupDialogGuard = Effect.fn("PiStartupDialogs.scopedGuard")(function* (directory?: string) {
  const folder = yield* Effect.acquireRelease(folders.make(directory), (made) =>
    folders.remove(made).pipe(Effect.orDie),
  );
  return yield* writePiStartupDialogGuard(folder);
});
