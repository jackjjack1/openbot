import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Semaphore } from "effect";
import { providerCall } from "./provider-client-effects";

export function piExtensionFolders(prefix: string) {
  const ownFolders = new Set<string>();
  const gate = Semaphore.makeUnsafe(1);

  const removeLeftovers = Effect.fn("PiExtensionFolders.removeLeftovers")(function* (root: string) {
    const names = yield* providerCall(() => readdir(root)).pipe(Effect.orElseSucceed((): string[] => []));
    for (const name of names) {
      const folder = join(root, name);
      if (!name.startsWith(prefix) || ownFolders.has(folder)) continue;
      yield* providerCall(() => rm(folder, { recursive: true, force: true })).pipe(Effect.ignore);
    }
  });

  const make = Effect.fn("PiExtensionFolders.make")(function* (directory: string | undefined) {
    if (!directory) return yield* providerCall(() => mkdtemp(join(tmpdir(), prefix)));
    yield* providerCall(() => mkdir(directory, { recursive: true, mode: 0o700 }));
    return yield* gate.withPermit(
      Effect.gen(function* () {
        yield* removeLeftovers(directory);
        const folder = yield* providerCall(() => mkdtemp(join(directory, prefix)));
        ownFolders.add(folder);
        return folder;
      }),
    );
  });

  const remove = (folder: string) =>
    providerCall(() => rm(folder, { recursive: true, force: true })).pipe(
      Effect.tap(() => Effect.sync(() => ownFolders.delete(folder))),
    );

  return { make, remove };
}
