import type { HostPhase } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { HostedServerTicker } from "./hosted-server-ticker";
import type { RemoteWorkflowError } from "./remote-service-effects";

const CHECK_INTERVAL_MS = 5_000;
const START_RETRY_DELAYS_MS = [10_000, 30_000, 60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];
const RETRY_PHASES: ReadonlySet<HostPhase> = new Set(["error", "idle", "unconfigured"]);

export interface HostedServerStartRetryOptions {
  hostPhase: () => HostPhase;
  startHost: () => Effect.Effect<unknown, RemoteWorkflowError>;
  onError: (message: string, error: unknown) => void;
  now?: () => number;
}

export class HostedServerStartRetry extends HostedServerTicker {
  readonly #options: HostedServerStartRetryOptions;
  readonly #now: () => number;
  #startFailures = 0;
  #nextStartAt = 0;

  constructor(options: HostedServerStartRetryOptions) {
    super(CHECK_INTERVAL_MS, (error) => options.onError("The server start retry failed.", error));
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  protected readonly runTick = Effect.fn("HostedServerStartRetry.tick")(function* (this: HostedServerStartRetry) {
    const now = this.#now();
    const phase = this.#options.hostPhase();
    if (phase === "online") {
      this.#startFailures = 0;
      this.#nextStartAt = 0;
      return;
    }
    if (!RETRY_PHASES.has(phase) || now < this.#nextStartAt) return;
    const delay = START_RETRY_DELAYS_MS[Math.min(this.#startFailures, START_RETRY_DELAYS_MS.length - 1)] ?? 0;
    this.#startFailures += 1;
    this.#nextStartAt = now + delay;
    yield* this.#options.startHost();
  });
}
