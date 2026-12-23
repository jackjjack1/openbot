import type { HostedServerActivityReport } from "@openbot/contracts/hosted-servers";
import { Effect } from "effect";
import { HostedServerTicker } from "./hosted-server-ticker";
import type { RemoteWorkflowError } from "./remote-service-effects";

const SAMPLE_INTERVAL_MS = 60_000;
const REPORT_INTERVAL_MS = 5 * 60_000;
export const CLIENT_USE_WINDOW_MS = REPORT_INTERVAL_MS;

export interface HostedServerActivityOptions {
  hostId: string;
  inUse: () => boolean;
  nextRunAt: () => number | null;
  report: (path: string, report: HostedServerActivityReport) => Effect.Effect<unknown, RemoteWorkflowError>;
  onError: (message: string, error: unknown) => void;
  now?: () => number;
}

export class HostedServerActivity extends HostedServerTicker {
  readonly #options: HostedServerActivityOptions;
  #wasInUse = false;
  #lastInUseReportAt: number | null = null;
  #reportedNextRunAt: number | null | undefined;

  constructor(options: HostedServerActivityOptions) {
    super(SAMPLE_INTERVAL_MS, (error) => options.onError("The hosted server activity report failed.", error));
    this.#options = options;
  }

  protected readonly runTick = Effect.fn("HostedServerActivity.tick")(function* (this: HostedServerActivity) {
    const now = this.#options.now?.() ?? Date.now();
    const inUse = this.#options.inUse();
    const nextRunAt = this.#options.nextRunAt();
    const useDue =
      inUse &&
      (!this.#wasInUse || this.#lastInUseReportAt === null || now - this.#lastInUseReportAt >= REPORT_INTERVAL_MS);
    if (!useDue && nextRunAt === this.#reportedNextRunAt) {
      this.#wasInUse = inUse;
      return;
    }
    yield* this.#options.report(`/v2/hosting/servers/${encodeURIComponent(this.#options.hostId)}/activity`, {
      inUse,
      nextRunAt,
    });
    this.#wasInUse = inUse;
    this.#reportedNextRunAt = nextRunAt;
    if (inUse) this.#lastInUseReportAt = now;
  });
}
