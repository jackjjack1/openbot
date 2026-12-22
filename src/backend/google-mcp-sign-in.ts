import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import { GOOGLE_MCP_SCOPES } from "@openbot/contracts/google-mcp";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { GOOGLE_TOKEN_ENDPOINT, type GoogleOAuthTokenRequest } from "@openbot/contracts/signal-protocol/google-oauth";
import { sourceText } from "@openbot/i18n/source";
import type { Logger } from "@openbot/logging";
import type { Effect } from "effect";
import type { GoogleMcpUsage } from "./google-mcp-usage";

export type GoogleTokenBroker = (request: GoogleOAuthTokenRequest, signal: AbortSignal) => Promise<Response>;

export interface GoogleSignIn {
  clientId: string;
  broker: GoogleTokenBroker;
  prepare: () => Effect.Effect<void, Error>;
  usage: GoogleMcpUsage;
}

function scopeNames(scope: string): string[] {
  return scope.split(/\s+/).filter(Boolean);
}

function scopesWithin(scope: string, allowed: string): string {
  const permitted = new Set(scopeNames(allowed));
  return scopeNames(scope)
    .filter((name) => permitted.has(name))
    .join(" ");
}

export function grantableScope(scope: string, allowed: string, granted: string | undefined): string {
  const named = scopeNames(scope);
  const within = scopeNames(scopesWithin(scope, allowed));
  const held = new Set(scopeNames(granted ?? ""));
  const grantsMore = within.length === named.length || granted === undefined || within.some((name) => !held.has(name));
  return grantsMore ? within.join(" ") : "";
}

export function isGoogleSignInApp(resource: string, app: { clientSecret?: string | undefined }): boolean {
  return Object.hasOwn(GOOGLE_MCP_SCOPES, resource) && app.clientSecret === undefined;
}

const GOOGLE_ISSUER = "https://accounts.google.com";
const GOOGLE_AUTHORIZATION_METADATA = {
  issuer: GOOGLE_ISSUER,
  authorization_endpoint: `${GOOGLE_ISSUER}/o/oauth2/v2/auth`,
  token_endpoint: GOOGLE_TOKEN_ENDPOINT,
  response_types_supported: ["code"],
  code_challenge_methods_supported: ["S256"],
};

export function withGoogleDiscoveryFallback(
  fetch: FetchLike,
  resource: string,
  logger: Pick<Logger, "warn"> | undefined,
): FetchLike {
  const { origin, pathname } = new URL(resource);
  const root = `${origin}/.well-known/oauth-protected-resource`;
  return async (input, init) => {
    const url = String(input);
    const protectedResource = url === root || url === root + pathname;
    const oauth = url === `${GOOGLE_ISSUER}/.well-known/oauth-authorization-server`;
    const openid = url === `${GOOGLE_ISSUER}/.well-known/openid-configuration`;
    if ((init?.method ?? "GET") !== "GET" || !(protectedResource || oauth || openid)) return fetch(input, init);

    const read = (address: string) =>
      fetch(address, init).catch((error: unknown) => {
        if (!(error instanceof TypeError) || init?.signal?.aborted || oauth) throw error;
        return null;
      });
    let response = await read(url);
    if (response?.ok) return response;
    if (response && response.status < 500) {
      if (oauth) return response;
      if (url === root + pathname) {
        await response.body?.cancel();
        response = await read(root);
        if (response?.ok) return response;
      }
    }
    await response?.body?.cancel();
    logger?.warn("Google sign-in discovery failed. Using the published Google addresses.", {
      origin,
      document: protectedResource ? "resource" : "issuer",
      status: response?.status,
    });
    return Response.json(
      protectedResource ? { resource, authorization_servers: [GOOGLE_ISSUER] } : GOOGLE_AUTHORIZATION_METADATA,
    );
  };
}

export function withGoogleTokenBroker(
  fetch: FetchLike,
  google: GoogleSignIn,
  signal: AbortSignal,
  server: { account: string; resource: string },
): FetchLike {
  return async (input, init) => {
    const url = input instanceof URL ? input.href : String(input);
    if (init?.method !== "POST" || url !== GOOGLE_TOKEN_ENDPOINT || !(init.body instanceof URLSearchParams))
      return fetch(input, init);
    const form = init.body;
    if (form.get("client_id") !== google.clientId) return fetch(input, init);
    const request = tokenRequest(form, google.clientId);
    if (!request) return fetch(input, init);
    return brokerToken(google, request, server, init.signal ?? signal);
  };
}

async function brokerToken(
  google: GoogleSignIn,
  request: GoogleOAuthTokenRequest,
  { account, resource }: { account: string; resource: string },
  signal: AbortSignal,
): Promise<Response> {
  const usage = google.usage.report(account);
  const apps = google.usage.appsReport(resource);
  let response = await google.broker({ ...request, usage, ...(apps ? { apps } : {}) }, signal);
  let refusal = await brokerRefusal(response);
  if (refusal === "invalid_request") {
    response = await google.broker(request, signal);
    refusal = await brokerRefusal(response);
  }
  google.usage.sync(account, usage.day, response.headers);
  if (refusal === "monthly_limit") throw new Error(sourceText("error.backend.googleAppsMonthlyLimit"));
  if (refusal !== null) throw new Error(sourceText("error.backend.googleSignInUnavailable"));
  return response;
}

async function brokerRefusal(response: Response): Promise<string | null> {
  if (response.ok) return null;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  return isDynamicRecord(body) && body.error === "openbot_broker" && isString(body.code) ? body.code : null;
}

function tokenRequest(form: URLSearchParams, clientId: string): GoogleOAuthTokenRequest | null {
  const resource = form.get("resource");
  const optional = resource ? { resource } : {};
  const grant = form.get("grant_type");
  if (grant === "authorization_code") {
    const code = form.get("code");
    const codeVerifier = form.get("code_verifier");
    const redirectUri = form.get("redirect_uri");
    if (!code || !codeVerifier || !redirectUri) return null;
    return { grant, clientId, code, codeVerifier, redirectUri, ...optional };
  }
  if (grant === "refresh_token") {
    const refreshToken = form.get("refresh_token");
    if (!refreshToken) return null;
    return { grant, clientId, refreshToken, ...optional };
  }
  return null;
}
