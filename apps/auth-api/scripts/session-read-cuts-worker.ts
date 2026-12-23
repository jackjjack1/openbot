import "../src/routes/v1/auth/access-token";
import "../src/routes/v1/auth/logout";
import "../src/routes/v1/me";
import "../src/routes/v1/mobile-auth/session";
import "../src/routes/v2/remote/sessions/index";
import { defaultFollowUpPreferences } from "@openbot/contracts/follow-up-preferences";
import { Effect } from "effect";
import type { AccountLive } from "../src/server/account-live-object";
import { withD1RequestSession } from "../src/server/d1-request-session";
import { runApiEffect } from "../src/server/effect-runtime";
import { withRequestAuthEventLeases } from "../src/server/remote-control-plane";
import { requestUser } from "../src/server/request-auth";
import { syncSessionTruthUsers } from "../src/server/session-truth";
import type { SessionTruthSnapshot } from "../src/server/session-truth-store";
import type { WorkerBindings } from "../src/server/types";
import { shimRouteHandler } from "./file-route-shim";
import { MeasuredAccountLive } from "./measured-account-live";

export { HostState } from "../src/server/host-state-object";

export class CountedAccountLive extends MeasuredAccountLive {
  #sessionReads = 0;

  override sessionTruthRead(...args: Parameters<AccountLive["sessionTruthRead"]>) {
    this.#sessionReads += 1;
    return super.sessionTruthRead(...args);
  }

  sessionTruthReads(): number {
    return this.#sessionReads;
  }

  hold(ms: number): void {
    void this.ctx.blockConcurrencyWhile(() => new Promise<void>((done) => setTimeout(done, ms)));
  }
}

interface ProbeBindings extends WorkerBindings {
  readonly ACCOUNT_LIVE: DurableObjectNamespace<CountedAccountLive>;
}

export type ReadCutsProbeRequest =
  | { op: "reads"; userIds: string[] }
  | { op: "hold"; userId: string; ms: number }
  | { op: "object-revoke"; userId: string; sessionId: string; tokenHash: string }
  | { op: "foreign-revoke"; sessionId: string }
  | { op: "other-isolate-save"; userId: string; revision: number };

export interface ReadCutsProbeResult {
  ok: true;
  reads?: number;
}

const ROUTES = [
  { method: "POST", path: "/v1/auth/access-token" },
  { method: "POST", path: "/v1/auth/logout" },
  { method: "GET", path: "/v1/me" },
  { method: "GET", path: "/v1/mobile-auth/session" },
  { method: "POST", path: "/v2/remote/sessions/" },
] as const;

const STRICT_URL = "https://auth.test/v1/me/deletion";

function routeResponse(request: Request): Response | Promise<Response> {
  const url = new URL(request.url);
  const route = ROUTES.find((candidate) => candidate.method === request.method && candidate.path === url.pathname);
  if (!route) return new Response(null, { status: 404 });
  const handler = shimRouteHandler(route.method, route.path);
  if (!handler) throw new Error(`No handler for ${route.method} ${route.path}.`);
  return handler({ request, params: {} });
}

async function userResponse(request: Request): Promise<Response> {
  const user = await runApiEffect(requestUser(request));
  return Response.json({ userId: user?.id ?? null }, { status: user ? 200 : 401 });
}

function strictResponse(request: Request): Promise<Response> {
  return userResponse(new Request(STRICT_URL, { method: "POST", headers: request.headers }));
}

function revokedSnapshot(userId: string, sessionId: string, tokenHash: string, now: number): SessionTruthSnapshot {
  return {
    readAt: now,
    userExists: true,
    user: {
      id: userId,
      email: `${userId}@example.test`,
      name: userId,
      avatar_url: null,
      analytics_enabled: null,
      chat_color: null,
    },
    authComplete: false,
    watchComplete: false,
    auth: [
      {
        id: sessionId,
        tokenHash,
        createdAt: 1,
        expiresAt: Number.MAX_SAFE_INTEGER,
        usedAt: now,
        revokedAt: now,
        deviceId: null,
        deviceName: null,
        platform: null,
        linkHostId: null,
      },
    ],
    watch: [],
  };
}

async function probe(request: ReadCutsProbeRequest, env: ProbeBindings): Promise<ReadCutsProbeResult> {
  const stub = (userId: string) => env.ACCOUNT_LIVE.get(env.ACCOUNT_LIVE.idFromName(userId));
  switch (request.op) {
    case "reads": {
      const counts = await Promise.all(request.userIds.map((userId) => stub(userId).sessionTruthReads()));
      return { ok: true, reads: counts.reduce((total, count) => total + count, 0) };
    }
    case "hold":
      await stub(request.userId).hold(request.ms);
      return { ok: true };
    case "object-revoke":
      await stub(request.userId).sessionTruthSync(
        revokedSnapshot(request.userId, request.sessionId, request.tokenHash, Date.now()),
      );
      return { ok: true };
    case "foreign-revoke":
      await env.DB.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE id = ?")
        .bind(Date.now(), request.sessionId)
        .run();
      return { ok: true };
    case "other-isolate-save":
      await env.DB.prepare("UPDATE users SET follow_up_preferences = ?, updated_at = ? WHERE id = ?")
        .bind(
          JSON.stringify({ ...defaultFollowUpPreferences("Europe/Warsaw"), revision: request.revision }),
          Date.now(),
          request.userId,
        )
        .run();
      await Effect.runPromise(syncSessionTruthUsers(env, [request.userId]));
      return { ok: true };
  }
}

function serve(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/__strict") return strictResponse(request);
  if (pathname === "/__cached") return userResponse(request);
  return Promise.resolve(routeResponse(request));
}

export default {
  async fetch(request: Request, env: ProbeBindings): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/__probe" && request.method === "POST") {
      const body: ReadCutsProbeRequest = await request.json();
      return Response.json(await probe(body, env));
    }
    return withRequestAuthEventLeases(() => withD1RequestSession(request, env.DB, () => serve(request)));
  },
};
