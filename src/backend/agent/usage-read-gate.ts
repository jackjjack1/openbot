import { Effect, Semaphore } from "effect";

const USAGE_READ_INTERVAL_MS = 4 * 60_000;
const USAGE_RETRY_MS = 5 * 60_000;
const USAGE_RETRY_MAX_MS = 60 * 60_000;
const USAGE_SOON_RETRY_MS = 60_000;
const USAGE_SOON_RETRY_MAX_MS = USAGE_READ_INTERVAL_MS;

export class UsageReadGate {
  #nextReadAt = 0;
  #readAt = 0;
  #observedAt = 0;
  #failures = 0;
  #generation = 0;
  #failureGeneration = 0;
  readonly #lock = Semaphore.makeUnsafe(1);

  get readAt(): number {
    return this.#readAt;
  }

  recordReading(): void {
    this.#observedAt = Date.now();
  }

  hasRecentReading(): boolean {
    const age = Date.now() - this.#observedAt;
    return this.#observedAt > 0 && age >= 0 && age <= 10 * 60_000;
  }

  run<A, E, R>(options: {
    read: Effect.Effect<A, E, R>;
    kept: () => A;
    stale?: (readAt: number) => boolean;
    retriesSoon?: (error: E) => boolean;
  }): Effect.Effect<A, E, R> {
    return this.#lock.withPermit(
      Effect.suspend(() => {
        const due = Date.now() >= this.#nextReadAt || (this.#failures === 0 && options.stale?.(this.#readAt) === true);
        if (!due) return Effect.succeed(options.kept());
        const generation = this.#generation;
        const failureGeneration = this.#failureGeneration;
        const startedAt = Date.now();
        return options.read.pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              if (generation === this.#generation) this.succeeded(startedAt);
            }),
          ),
          Effect.tapError((error) =>
            Effect.sync(() => this.#failed(generation, failureGeneration, options.retriesSoon?.(error) === true)),
          ),
        );
      }),
    );
  }

  unlessWaiting<A, E, R>(options: {
    read: Effect.Effect<A, E, R>;
    waiting: () => A;
    retriesSoon?: (error: E) => boolean;
  }): Effect.Effect<A, E, R> {
    return Effect.suspend(() => {
      if (this.#failures > 0 && Date.now() < this.#nextReadAt) return Effect.succeed(options.waiting());
      const generation = this.#generation;
      const failureGeneration = this.#failureGeneration;
      return options.read.pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            if (generation === this.#generation) this.#failures = 0;
          }),
        ),
        Effect.tapError((error) =>
          Effect.sync(() => this.#failed(generation, failureGeneration, options.retriesSoon?.(error) === true)),
        ),
      );
    });
  }

  endFailureWait(): void {
    this.#failureGeneration += 1;
    if (this.#failures === 0) return;
    this.#failures = 0;
    this.#nextReadAt = 0;
  }

  #failed(generation: number, failureGeneration: number, soon: boolean): void {
    if (generation !== this.#generation || failureGeneration !== this.#failureGeneration) return;
    this.#failures += 1;
    const [first, max] = soon ? [USAGE_SOON_RETRY_MS, USAGE_SOON_RETRY_MAX_MS] : [USAGE_RETRY_MS, USAGE_RETRY_MAX_MS];
    this.#nextReadAt = Date.now() + Math.min(first * 2 ** (this.#failures - 1), max);
  }

  succeeded(startedAt = Date.now()): void {
    this.#failures = 0;
    this.#readAt = startedAt;
    this.#nextReadAt = Date.now() + USAGE_READ_INTERVAL_MS;
  }

  reset(): void {
    this.#generation += 1;
    this.#failures = 0;
    this.#readAt = 0;
    this.#observedAt = 0;
    this.#nextReadAt = 0;
  }
}
