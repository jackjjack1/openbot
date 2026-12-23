import { Effect } from "effect";

export type ForkRoutineRun = (run: Effect.Effect<void>) => void;

export interface RoutineDueSource {
  nextDueAt(): string | null;
  processDue(
    now: Date,
    active: () => boolean,
    forkRun?: ForkRoutineRun,
  ): Effect.Effect<void, { readonly cause: unknown }>;
  clockMovedBack?(now: Date): void;
}

const MAX_DELAY = 60_000;
const MIN_REFIRE_GAP = 2_000;
const CLOCK_STEP_BACK_MS = 60_000;

const clockOffset = () => Date.now() - performance.now();

export class RoutineTimer {
  #timer: NodeJS.Timeout | null = null;
  #firing = false;
  #suspended = false;
  #held = false;
  #lastFiredAt = Number.NEGATIVE_INFINITY;
  #readFailing = false;
  #clockOffset = clockOffset();
  #recheckingClock = false;

  constructor(
    private readonly sources: () => Iterable<RoutineDueSource>,
    private readonly isRunning: () => boolean,
    private readonly onError: (code: string, error: unknown) => void,
    private readonly forkRun?: ForkRoutineRun,
  ) {}

  arm(): void {
    if (this.#firing || this.#recheckingClock) return;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#paused() || !this.isRunning()) return;
    let earliest: string | null;
    try {
      this.#recheckMovedBackClock();
      earliest = this.nextDueAt();
    } catch (error) {
      this.#retryArmAfterReadFailure(error);
      return;
    }
    this.#readFailing = false;
    if (!earliest) return;
    const dueAt = new Date(earliest).getTime();
    const refireGap = this.#lastFiredAt + MIN_REFIRE_GAP - performance.now();
    const delay = Math.max(0, Math.min(dueAt - Date.now(), MAX_DELAY), refireGap);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (Date.now() < dueAt) {
        this.arm();
        return;
      }
      Effect.runFork(this.#fire());
    }, delay);
    this.#timer.unref?.();
  }

  #recheckMovedBackClock(): void {
    const previous = this.#clockOffset;
    const current = clockOffset();
    if (previous - current <= CLOCK_STEP_BACK_MS) {
      this.#clockOffset = Math.max(previous, current);
      return;
    }
    this.#clockOffset = current;
    this.#recheckingClock = true;
    try {
      const now = new Date();
      for (const source of this.sources()) source.clockMovedBack?.(now);
    } catch (error) {
      this.#clockOffset = previous;
      throw error;
    } finally {
      this.#recheckingClock = false;
    }
  }

  #retryArmAfterReadFailure(error: unknown): void {
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.arm();
    }, MAX_DELAY);
    this.#timer.unref?.();
    if (this.#readFailing) return;
    this.#readFailing = true;
    this.onError("routine_scheduler_failed", error);
  }

  nextDueAt(): string | null {
    let earliest: string | null = null;
    for (const source of this.sources()) {
      const dueAt = source.nextDueAt();
      if (dueAt && (!earliest || dueAt < earliest)) earliest = dueAt;
    }
    return earliest;
  }

  suspend(): void {
    this.#suspended = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  resume(): void {
    this.#suspended = false;
    this.arm();
  }

  hold(): void {
    this.#held = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  get held(): boolean {
    return this.#held;
  }

  release(): void {
    this.#held = false;
    this.arm();
  }

  #paused(): boolean {
    return this.#suspended || this.#held;
  }

  dispose(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  readonly #fire = Effect.fn("RoutineTimer.fire")(function* (this: RoutineTimer) {
    const now = new Date();
    const active = () => this.isRunning() && !this.#paused();
    this.#firing = true;
    yield* Effect.gen({ self: this }, function* () {
      for (const source of this.sources()) {
        if (!active()) break;
        yield* source
          .processDue(now, active, this.forkRun)
          .pipe(Effect.catch((failure) => Effect.sync(() => this.onError("routine_scheduler_failed", failure.cause))));
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          this.#firing = false;
          this.#lastFiredAt = performance.now();
          this.arm();
        }),
      ),
    );
  }, Effect.uninterruptible);
}
