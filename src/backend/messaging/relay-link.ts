import { Effect } from "effect";
import type { IngressState, MessagingIngress, TransportSink } from "./messaging-types";

const RECENT_EVENTS = 2_000;

export interface RelayLinkOptions {
  platform: Parameters<MessagingIngress["acquire"]>[0];
  ingress: MessagingIngress;
  onRoutes(changed: (linked: boolean) => void): () => void;
  available?(): boolean;
}

export class RelayLink {
  readonly #options: RelayLinkOptions;
  readonly #seen = new Set<string | number>();
  #sink: TransportSink | null = null;
  #release: (() => void) | null = null;
  #unsubscribe: (() => void) | null = null;
  #unsubscribeRoutes: (() => void) | null = null;
  #linked = true;

  constructor(options: RelayLinkOptions) {
    this.#options = options;
  }

  get sink(): TransportSink | null {
    return this.#sink;
  }

  start(sink: TransportSink): void {
    const { ingress, platform, onRoutes } = this.#options;
    this.#sink = sink;
    this.#unsubscribeRoutes ??= onRoutes((linked) => {
      this.#linked = linked;
      this.#report(ingress.state());
    });
    this.#release ??= ingress.acquire(platform);
    this.#unsubscribe ??= ingress.onState((state) => this.#report(state));
    this.#report(ingress.state());
  }

  readonly stop = Effect.fn("RelayLink.stop")(() =>
    Effect.sync(() => {
      this.#sink = null;
      this.#unsubscribe?.();
      this.#unsubscribe = null;
      this.#unsubscribeRoutes?.();
      this.#unsubscribeRoutes = null;
      this.#linked = true;
      this.#release?.();
      this.#release = null;
    }),
  );

  remember(key: string | number): boolean {
    if (this.#seen.has(key)) return true;
    this.#seen.add(key);
    if (this.#seen.size > RECENT_EVENTS) {
      const oldest = this.#seen.values().next().value;
      if (oldest !== undefined) this.#seen.delete(oldest);
    }
    return false;
  }

  #report(state: IngressState): void {
    this.#sink?.state(
      state === "online" && (this.#options.available?.() ?? true)
        ? this.#linked
          ? "connected"
          : "not_linked"
        : state === "connecting"
          ? "connecting"
          : "relay_unavailable",
    );
  }
}
