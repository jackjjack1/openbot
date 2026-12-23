import { Effect } from "effect";
import { ACCOUNT_ANALYTICS_SCHEMA_VERSION, createAccountEventDelivery } from "../src/server/account-analytics";
import { HostState } from "../src/server/host-state-object";
import type { HostTruthAnswer } from "../src/server/host-truth-object";
import { OBJECT_FAILURE_REPORT_INTERVAL_MS, takeObjectCallFailures } from "../src/server/observed-objects";
import { createWorkerHandler } from "../src/server/worker-handler";

const FAILURE_MESSAGE =
  "Host 3f1c2a10-1234-4abc-8def-0123456789ab of owner@example.test has session 0123456789abcdef0123 and no answer.";

export class FailingHostState extends HostState {
  override async readTruth(): Promise<HostTruthAnswer> {
    throw new Error(FAILURE_MESSAGE);
  }
}

interface ProbeBindings {
  readonly HOST_STATE: DurableObjectNamespace<FailingHostState>;
}

export interface ProbeCalls {
  fetchedStatus: number;
  sameId: boolean;
  caughtMessage: string | null;
  caughtRemote: boolean;
  colo: string | null;
}

export interface ProbeReport {
  waitUntilCalls: number;
}

export interface ProbeTake {
  events: number;
  bodies: string[];
  schemaVersion: number;
}

const PROBE_HOST = "probe-host";

const handler = createWorkerHandler(async (request, bindings) => {
  if (new URL(request.url).searchParams.get("op") !== "calls") return new Response(null, { status: 204 });
  const namespace = bindings.HOST_STATE;
  if (!namespace) return new Response("missing HOST_STATE", { status: 500 });
  const stub = namespace.getByName(PROBE_HOST);
  const fetched = await stub.fetch("https://object.test/");
  await fetched.body?.cancel();
  let caught: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await stub.readTruth();
    } catch (error) {
      caught = error;
    }
  }
  const calls: ProbeCalls = {
    fetchedStatus: fetched.status,
    sameId: stub.id.toString() === namespace.idFromName(PROBE_HOST).toString(),
    caughtMessage: caught instanceof Error ? caught.message : null,
    caughtRemote: typeof caught === "object" && caught !== null && "remote" in caught && caught.remote === true,
    colo: null,
  };
  return Response.json(calls);
});

async function take(intervals: number): Promise<ProbeTake> {
  const bodies: string[] = [];
  const events = takeObjectCallFailures(Date.now() + intervals * (OBJECT_FAILURE_REPORT_INTERVAL_MS + 1_000));
  const deliver = createAccountEventDelivery({
    clientId: "probe-client",
    clientSecret: "probe-secret",
    fetch: async (_input, init) => {
      bodies.push(typeof init.body === "string" ? init.body : "");
      return new Response(null, { status: 202 });
    },
  });
  await Effect.runPromise(Effect.forEach(events, deliver, { discard: true }));
  return { events: events.length, bodies, schemaVersion: ACCOUNT_ANALYTICS_SCHEMA_VERSION };
}

export default {
  async fetch(request: Request, env: ProbeBindings, context: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const op = url.searchParams.get("op");
    if (op === "take") return Response.json(await take(Number(url.searchParams.get("intervals"))));
    let waitUntilCalls = 0;
    const counted = {
      waitUntil(promise: Promise<unknown>) {
        waitUntilCalls += 1;
        context.waitUntil(promise);
      },
    };
    const bindings = {
      MARKETPLACE_INGRESS_RATE_LIMITER: { limit: async () => ({ success: true }) },
      HOST_STATE: env.HOST_STATE,
    };
    const response = await handler.fetch(request, bindings, counted);
    if (op === "calls") {
      const calls: ProbeCalls = await response.json();
      const cf = request.cf;
      return Response.json({ ...calls, colo: typeof cf?.colo === "string" ? cf.colo : null });
    }
    await response.body?.cancel();
    const report: ProbeReport = { waitUntilCalls };
    return Response.json(report);
  },
};
