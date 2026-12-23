import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect, Schema } from "effect";
import { readLimitedBody } from "../backend/limited-body";
import type { CustomProviderConfig } from "../backend/opencode-config";
import { probeModels } from "./model-server-probe";

const SHOW_BODY_LIMIT = 4 * 1024 * 1024;

const REASONING_PROBE_TIMEOUT_MS = 3_000;

const SHOW_CONCURRENCY = 4;

export const MODEL_REASONING_RETRY_WAITS_MS = [0, 5_000, 20_000, 60_000] as const;

class ReasoningUnknown extends Schema.TaggedError<ReasoningUnknown>()("ReasoningUnknown", {
  unreachable: Schema.Boolean,
}) {}

const UNREACHABLE = "unreachable" as const;

function ollamaRoot(baseUrl: string): string | null {
  const url = URL.parse(baseUrl);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  const path = url.pathname.replace(/\/+$/, "");
  return path.endsWith("/v1") ? `${url.origin}${path.slice(0, -"/v1".length)}` : null;
}

const readJson = Effect.fn("ModelReasoningProbe.readJson")(function* (
  url: string,
  headers: Headers,
  body: string | null,
): Effect.fn.Return<DynamicRecord, ReasoningUnknown> {
  const response = yield* Effect.tryPromise({
    try: (signal) => fetch(url, { method: body === null ? "GET" : "POST", headers, body, redirect: "manual", signal }),
    catch: () => new ReasoningUnknown({ unreachable: true }),
  });
  const refused = () => new ReasoningUnknown({ unreachable: false });
  if (!response.ok) {
    yield* Effect.promise(() => response.body?.cancel().catch(() => undefined) ?? Promise.resolve());
    return yield* refused();
  }
  const text = yield* readLimitedBody(response, SHOW_BODY_LIMIT, refused);
  const value = yield* Effect.try({ try: (): unknown => JSON.parse(text.toString("utf8")), catch: refused });
  return isDynamicRecord(value) ? value : yield* refused();
});

type EndpointEfforts = NonNullable<CustomProviderConfig["endpointEfforts"]>;

const NO_EFFORTS: EndpointEfforts = new Map();

export type ReasoningProbe = (
  target: Pick<CustomProviderConfig, "baseUrl" | "apiKey" | "headers">,
  models: readonly string[],
) => Effect.Effect<EndpointEfforts | null | typeof UNREACHABLE>;

const ollamaEfforts = Effect.fn("ModelReasoningProbe.ollamaEfforts")(function* (
  root: string,
  headers: Headers,
  models: readonly string[],
): Effect.fn.Return<EndpointEfforts | null, ReasoningUnknown> {
  const version = yield* readJson(`${root}/api/version`, headers, null);
  if (!isString(version.version)) return null;
  const found = yield* Effect.forEach(
    models,
    (model) =>
      readJson(`${root}/api/show`, headers, JSON.stringify({ model })).pipe(
        Effect.map((shown) =>
          Array.isArray(shown.capabilities) && !shown.capabilities.includes("thinking") ? [[model, []] as const] : [],
        ),
        Effect.catch(() => Effect.succeed([])),
      ),
    { concurrency: SHOW_CONCURRENCY },
  );
  return new Map(found.flat());
});

const listedEfforts = Effect.fn("ModelReasoningProbe.listedEfforts")(function* (
  target: Parameters<ReasoningProbe>[0],
  models: readonly string[],
): Effect.fn.Return<EndpointEfforts | null, ReasoningUnknown> {
  const listed = yield* probeModels(target, REASONING_PROBE_TIMEOUT_MS, new Set(models)).pipe(
    Effect.mapError(
      (error) =>
        new ReasoningUnknown({
          unreachable: error._tag === "ModelServerUnavailable" || error._tag === "ModelServerTimeout",
        }),
    ),
  );
  const efforts = new Map(
    listed.flatMap(({ id, reasoningEfforts }) =>
      reasoningEfforts ? [[id, reasoningEfforts.filter((effort) => effort !== "none")] as const] : [],
    ),
  );
  return efforts.size > 0 ? efforts : null;
});

function requestHeaders(target: Parameters<ReasoningProbe>[0]): Headers {
  const headers = new Headers({ Accept: "application/json", "Content-Type": "application/json" });
  for (const header of target.headers) headers.set(header.name, header.value);
  if (target.apiKey) headers.set("Authorization", `Bearer ${target.apiKey}`);
  return headers;
}

const probeEndpointEfforts: ReasoningProbe = Effect.fn("ModelReasoningProbe.probe")(function* (target, models) {
  const root = ollamaRoot(target.baseUrl);
  return yield* Effect.gen(function* () {
    const headers = yield* Effect.try({
      try: () => requestHeaders(target),
      catch: () => new ReasoningUnknown({ unreachable: false }),
    });
    const ollama =
      root === null
        ? null
        : yield* ollamaEfforts(root, headers, models).pipe(
            Effect.catch((unknown) => (unknown.unreachable ? Effect.fail(unknown) : Effect.succeed(null))),
          );
    return ollama ?? (yield* listedEfforts(target, models));
  }).pipe(
    Effect.catch((unknown) => Effect.succeed(unknown.unreachable ? UNREACHABLE : null)),
    Effect.timeoutOrElse({ duration: REASONING_PROBE_TIMEOUT_MS, orElse: () => Effect.succeed(UNREACHABLE) }),
  );
});

export interface ModelReasoningSupport {
  configs(): readonly CustomProviderConfig[];
  refresh(): Effect.Effect<{ changed: boolean; unreachable: boolean }>;
}

export function createModelReasoningSupport(
  source: () => readonly CustomProviderConfig[],
  probe: ReasoningProbe = probeEndpointEfforts,
): ModelReasoningSupport {
  let known = new Map<string, EndpointEfforts>();
  let latest = 0;
  const key = (provider: CustomProviderConfig) => `${provider.id}\n${provider.baseUrl}`;
  const comparable = (efforts: ReadonlyMap<string, EndpointEfforts>) =>
    JSON.stringify([...efforts].map(([id, models]) => [id, [...models].sort()]).sort());
  return {
    configs: () =>
      source().map((provider) => {
        const endpointEfforts = known.get(key(provider));
        return endpointEfforts ? { ...provider, endpointEfforts } : provider;
      }),
    refresh: Effect.fn("ModelReasoningSupport.refresh")(function* () {
      latest += 1;
      const run = latest;
      let unreachable = false;
      const answers = yield* Effect.forEach(
        source().filter((provider) => (provider.harness ?? "opencode") === "opencode"),
        (provider) => {
          const models = provider.models.filter((model) => model.reasoningEfforts === undefined).map(({ id }) => id);
          const answer = models.length > 0 ? probe(provider, models) : Effect.succeed(NO_EFFORTS);
          return answer.pipe(
            Effect.map((efforts) => {
              if (efforts === UNREACHABLE) unreachable = true;
              const answered = efforts === UNREACHABLE || efforts === null ? known.get(key(provider)) : efforts;
              return [key(provider), answered ?? NO_EFFORTS] as const;
            }),
          );
        },
        { concurrency: "unbounded" },
      );
      if (run !== latest) return { changed: false, unreachable: false };
      const next = new Map(answers.filter(([, efforts]) => efforts.size > 0));
      const changed = comparable(next) !== comparable(known);
      known = next;
      return { changed, unreachable };
    }),
  };
}
