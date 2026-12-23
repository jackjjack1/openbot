import { spawn } from "node:child_process";
import { Effect } from "effect";
import { type MacScreen, macScreenStaysLocked } from "./mac-screen-wake";

const IDLE_RELEASE_MS = 600_000;
const CAFFEINATE_PATH = "/usr/bin/caffeinate";

export type ReleaseDisplayHold = () => void;

export interface ComputerUseDisplayAwakeOptions {
  turnRunning: () => boolean;
  hold: (ended: () => void) => ReleaseDisplayHold;
  screen: MacScreen;
}

export function caffeinateDisplayHold(onError: (error: Error) => void) {
  return (ended: () => void): ReleaseDisplayHold => {
    const child = spawn(CAFFEINATE_PATH, ["-d", "-w", String(process.pid)], { stdio: "ignore" });
    child.once("error", (error) => {
      onError(error);
      ended();
    });
    child.once("exit", ended);
    child.unref();
    return () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    };
  };
}

export class ComputerUseDisplayAwake {
  readonly #options: ComputerUseDisplayAwakeOptions;
  #releaseHold: ReleaseDisplayHold | null = null;
  #idleRelease: ReturnType<typeof setTimeout> | null = null;
  #waking: Effect.Effect<void> | null = null;

  constructor(options: ComputerUseDisplayAwakeOptions) {
    this.#options = options;
  }

  noteToolCall(): Effect.Effect<void> | null {
    const firstCall = this.#releaseHold === null;
    if (firstCall) this.#startHold();
    if (this.#idleRelease) clearTimeout(this.#idleRelease);
    this.#idleRelease = setTimeout(() => this.release(), IDLE_RELEASE_MS);
    this.#idleRelease.unref?.();
    if (firstCall && this.#options.screen.locked()) this.#waking = this.#wake();
    return this.#waking;
  }

  #wake(): Effect.Effect<void> {
    const waking = Effect.runSync(
      Effect.cached(
        macScreenStaysLocked(this.#options.screen).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (this.#waking === waking) this.#waking = null;
            }),
          ),
          Effect.asVoid,
        ),
      ),
    );
    return waking;
  }

  turnEnded(): void {
    if (!this.#options.turnRunning()) this.release();
  }

  release(): void {
    if (this.#idleRelease) {
      clearTimeout(this.#idleRelease);
      this.#idleRelease = null;
    }
    this.#waking = null;
    const releaseHold = this.#releaseHold;
    if (releaseHold === null) return;
    this.#releaseHold = null;
    releaseHold();
  }

  #startHold(): void {
    let releaseHold: ReleaseDisplayHold | null = null;
    releaseHold = this.#options.hold(() => {
      if (releaseHold !== null && this.#releaseHold === releaseHold) this.#releaseHold = null;
    });
    this.#releaseHold = releaseHold;
  }
}
