import { type DynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { type AtomicFileWriteError, writeJsonFileAtomically } from "../atomic-json-file";
import type { DeletedEventCursor } from "../database/deleted-event-scrub";
import { readVersionedJsonFile } from "../versioned-json-store";

type ScrubTarget = Pick<DeletedEventCursor, "scope" | "ownerId">;

interface StoredProgress {
  threads: string[];
  channels: string[];
  files: string[];
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter(isString) : []);

const FORMAT = {
  current: 1,
  releases: {
    1: (file: DynamicRecord): StoredProgress => ({
      threads: strings(file.threads),
      channels: strings(file.channels),
      files: strings(file.files),
    }),
  },
};

export class RetentionProgress {
  readonly #path: string;
  readonly #scrubs = { thread: new Set<string>(), channel: new Set<string>() };
  #files: ReadonlySet<string> = new Set();
  #loaded = false;

  constructor(path: string) {
    this.#path = path;
  }

  readonly load = Effect.fn("RetentionProgress.load")(function* (this: RetentionProgress) {
    if (this.#loaded) return;
    const { value } = yield* readVersionedJsonFile(this.#path, FORMAT);
    for (const id of value?.threads ?? []) this.#scrubs.thread.add(id);
    for (const id of value?.channels ?? []) this.#scrubs.channel.add(id);
    this.#files = new Set(value?.files);
    this.#loaded = true;
  }).bind(this);

  scrubs(): ScrubTarget[] {
    return (["thread", "channel"] as const).flatMap((scope) =>
      [...this.#scrubs[scope]].map((ownerId) => ({ scope, ownerId })),
    );
  }

  pendingScrub({ scope, ownerId }: ScrubTarget): boolean {
    return this.#scrubs[scope].has(ownerId);
  }

  files(): ReadonlySet<string> {
    return this.#files;
  }

  startScrub({ scope, ownerId }: ScrubTarget): Effect.Effect<void, AtomicFileWriteError> {
    const scrubs = this.#scrubs[scope];
    if (scrubs.has(ownerId)) return Effect.void;
    scrubs.add(ownerId);
    return this.#save().pipe(Effect.tapError(() => Effect.sync(() => scrubs.delete(ownerId))));
  }

  endScrub({ scope, ownerId }: ScrubTarget): Effect.Effect<void, AtomicFileWriteError> {
    return this.#scrubs[scope].delete(ownerId) ? this.#save() : Effect.void;
  }

  setFiles(files: ReadonlySet<string>): Effect.Effect<void, AtomicFileWriteError> {
    if (files.size === 0 && this.#files.size === 0) return Effect.void;
    const previous = this.#files;
    this.#files = files;
    return this.#save().pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          this.#files = previous;
        }),
      ),
    );
  }

  #save(): Effect.Effect<void, AtomicFileWriteError> {
    return writeJsonFileAtomically(this.#path, {
      version: FORMAT.current,
      threads: [...this.#scrubs.thread],
      channels: [...this.#scrubs.channel],
      files: [...this.#files],
    });
  }
}
