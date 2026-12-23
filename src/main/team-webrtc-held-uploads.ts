import { rm } from "node:fs/promises";
import { TEAM_PROTOCOL_V2_MAX_FILE_SET_BYTES } from "@openbot/contracts/team-protocol/v2";
import { Effect, Fiber } from "effect";
import { remoteCall } from "./remote-service-effects";

const HOLD_MILLISECONDS = 10 * 60_000;

export interface UploadIdentity {
  sessionId: string;
  transferId: string;
  size: number;
  sha256: string;
}

export interface PartialUpload {
  path: string;
  received: number;
}

interface HeldUpload extends UploadIdentity {
  partial: Fiber.Fiber<PartialUpload | null>;
  timer: ReturnType<typeof setTimeout>;
}

export class TeamWebRtcHeldUploads {
  readonly #held = new Map<string, HeldUpload>();

  constructor(readonly directory: string) {}

  hold(identity: UploadIdentity, release: Effect.Effect<PartialUpload | null>): void {
    this.#makeRoom(identity);
    const key = uploadKey(identity);
    const timer = setTimeout(() => this.#discardLater(key), HOLD_MILLISECONDS);
    timer.unref?.();
    this.#held.set(key, { ...identity, partial: Effect.runFork(release), timer });
  }

  readonly take = Effect.fn("TeamHeldUploads.take")(function* (this: TeamWebRtcHeldUploads, identity: UploadIdentity) {
    const key = uploadKey(identity);
    const held = this.#held.get(key);
    if (!held) return null;
    if (held.size !== identity.size || held.sha256 !== identity.sha256) {
      yield* this.#discard(key);
      return null;
    }
    this.#forget(key, held);
    return yield* Fiber.join(held.partial);
  });

  readonly dropSession = Effect.fn("TeamHeldUploads.dropSession")(function* (
    this: TeamWebRtcHeldUploads,
    sessionId: string,
  ) {
    const keys = [...this.#held].filter(([, held]) => held.sessionId === sessionId).map(([key]) => key);
    yield* Effect.forEach(keys, (key) => this.#discard(key), { concurrency: "unbounded", discard: true });
  });

  readonly dropAll = Effect.fn("TeamHeldUploads.dropAll")(function* (this: TeamWebRtcHeldUploads) {
    yield* Effect.forEach([...this.#held.keys()], (key) => this.#discard(key), {
      concurrency: "unbounded",
      discard: true,
    });
  });

  #makeRoom({ sessionId, size }: UploadIdentity): void {
    const older = [...this.#held].filter(([, held]) => held.sessionId === sessionId);
    let bytes = older.reduce((sum, [, held]) => sum + held.size, size);
    for (const [key, held] of older) {
      if (bytes <= TEAM_PROTOCOL_V2_MAX_FILE_SET_BYTES) return;
      bytes -= held.size;
      this.#discardLater(key);
    }
  }

  #forget(key: string, held: HeldUpload): void {
    clearTimeout(held.timer);
    this.#held.delete(key);
  }

  #discardLater(key: string): void {
    Effect.runFork(this.#discard(key));
  }

  readonly #discard = Effect.fn("TeamHeldUploads.discard")(function* (this: TeamWebRtcHeldUploads, key: string) {
    const held = this.#held.get(key);
    if (!held) return;
    this.#forget(key, held);
    const partial = yield* Fiber.join(held.partial);
    if (partial) yield* remoteCall(() => rm(partial.path, { force: true })).pipe(Effect.ignore);
  });
}

function uploadKey({ sessionId, transferId }: Pick<UploadIdentity, "sessionId" | "transferId">): string {
  return `${sessionId}\0${transferId}`;
}
