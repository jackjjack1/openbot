import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { WEBHOOK_ROUTE_ID_PATTERN } from "@openbot/contracts/signal-protocol/webhook-route";
import { sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { Effect, Semaphore } from "effect";
import { z } from "zod";
import { writeFileAtomically } from "../backend/atomic-json-file";
import { type McpOperationError, mcpCall, mcpFailure, toMcpOperationError } from "../backend/mcp-effects";
import { WebhookRouteConflict } from "./host-events-api";

const logger = createOpenBotLogger("openbot-mcp");
const READY_TIMEOUT_MS = 15_000;
const READY_CHECK_MS = 100;
const addressSchema = z.strictObject({ routeId: z.string().regex(WEBHOOK_ROUTE_ID_PATTERN), url: z.url() });

type Address = z.output<typeof addressSchema>;

export interface McpPublicAddressOptions {
  available(): boolean;
  register(routeId: string): Effect.Effect<string, { readonly cause: unknown } | WebhookRouteConflict>;
  revoke(routeId: string): Effect.Effect<void, { readonly cause: unknown }>;
  acquire(): () => void;
  reconnect(): void;
  ready(): boolean;
}

export class McpPublicAddress {
  readonly #root: string;
  readonly #options: McpPublicAddressOptions;
  readonly #changes = Semaphore.makeUnsafe(1);
  #address: Address | null = null;
  #release: (() => void) | null = null;

  constructor(root: string, options: McpPublicAddressOptions) {
    this.#root = root;
    this.#options = options;
  }

  available(): boolean {
    return this.#options.available();
  }

  url(): string | null {
    return this.#address?.url ?? null;
  }

  serves(routeId: string): boolean {
    return this.#release !== null && this.#address?.routeId === routeId;
  }

  readonly open = Effect.fn("McpPublicAddress.open")(
    function* (this: McpPublicAddress) {
      if (!this.available()) return yield* unavailable();
      const address = yield* this.#register();
      this.#hold();
      yield* this.#awaitReady();
      return address.url;
    },
    (operation) => this.#changes.withPermit(operation),
  ).bind(this);

  readonly resume = Effect.fn("McpPublicAddress.resume")(
    function* (this: McpPublicAddress) {
      if (!this.available()) return;
      this.#address ??= yield* this.#read();
      if (this.#address) this.#hold();
      yield* this.#register().pipe(
        Effect.tap(() => Effect.sync(() => this.#hold())),
        Effect.ignore,
      );
    },
    (operation) => this.#changes.withPermit(operation),
  ).bind(this);

  readonly close = Effect.fn("McpPublicAddress.close")(
    function* (this: McpPublicAddress) {
      this.stop();
      const address = this.#address ?? (yield* this.#read());
      this.#address = null;
      if (!address) return;
      yield* this.#options.revoke(address.routeId).pipe(
        Effect.andThen(mcpCall(() => unlink(this.#file()))),
        Effect.catch((failure) =>
          Effect.sync(() => logger.warn("The public MCP address was not removed yet.", toLogValue(failure.cause))),
        ),
      );
    },
    (operation) => this.#changes.withPermit(operation),
  ).bind(this);

  stop(): void {
    this.#release?.();
    this.#release = null;
  }

  #file(): string {
    return join(this.#root, "public-address.json");
  }

  #read(): Effect.Effect<Address | null> {
    return mcpCall(async () => addressSchema.parse(JSON.parse(await readFile(this.#file(), "utf8")))).pipe(
      Effect.orElseSucceed(() => null),
    );
  }

  readonly #register = Effect.fn("McpPublicAddress.register")(function* (
    this: McpPublicAddress,
  ): Effect.fn.Return<Address, McpOperationError> {
    const saved = this.#address ?? (yield* this.#read());
    const registered = yield* this.#registerRoute(saved?.routeId ?? newRouteId()).pipe(
      Effect.catch((failure) =>
        failure instanceof WebhookRouteConflict ? this.#registerRoute(newRouteId()) : Effect.fail(failure),
      ),
      Effect.tapError((failure) =>
        Effect.sync(() => logger.warn("The public MCP address was not registered.", toLogValue(failure))),
      ),
      Effect.mapError(unavailable),
    );
    if (saved?.routeId !== registered.routeId || saved.url !== registered.url) {
      yield* mcpCall(() => mkdir(this.#root, { recursive: true, mode: 0o700 }));
      yield* writeFileAtomically(this.#file(), JSON.stringify(registered)).pipe(toMcpOperationError);
    }
    if (this.#release && this.#address?.routeId !== registered.routeId) this.#options.reconnect();
    this.#address = registered;
    return registered;
  });

  #registerRoute(routeId: string) {
    return this.#options.register(routeId).pipe(Effect.map((url): Address => ({ routeId, url })));
  }

  #hold(): void {
    if (this.#release) return;
    this.#release = this.#options.acquire();
  }

  #awaitReady(): Effect.Effect<void, McpOperationError> {
    return Effect.gen({ self: this }, function* () {
      while (!this.#options.ready()) yield* Effect.sleep(READY_CHECK_MS);
    }).pipe(Effect.timeout(READY_TIMEOUT_MS), Effect.mapError(unavailable));
  }
}

function unavailable(): McpOperationError {
  return mcpFailure(new Error(sourceText("error.mcp.publicAddressUnavailable")));
}

function newRouteId(): string {
  return `mcp-${randomBytes(24).toString("base64url")}`;
}
