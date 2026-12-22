import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { GOOGLE_MCP_SCOPES } from "@openbot/contracts/google-mcp";
import { GOOGLE_TOKEN_ENDPOINT } from "@openbot/contracts/signal-protocol/google-oauth";
import { Effect } from "effect";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { GoogleMcpUsage } from "../src/backend/google-mcp-usage";
import { McpOAuth, type McpOAuthRecord, secureOAuthFetch } from "../src/backend/mcp-oauth-provider";

const gmail = "https://gmailmcp.googleapis.com/mcp/v1";
const issuer = "https://accounts.google.com";
const redirectUrl = "http://127.0.0.1:28417/mcp-auth";
const lookup = () => Effect.succeed(["192.0.2.1"]);
const cases = [
  "missing issuer metadata",
  "transport",
  "missing resource",
  "resource at root",
  "issuer unavailable",
  "cached resource origin",
  "network error",
  "live OpenID",
  "custom client",
] as const;

async function check(scenario: (typeof cases)[number]) {
  const records = new Map<string, McpOAuthRecord>();
  if (scenario === "cached resource origin")
    records.set(gmail, { discovery: { authorizationServerUrl: new URL("/", gmail).href } });
  if (scenario === "custom client") records.set(gmail, { app: { clientId: "custom", clientSecret: "example" } });
  const pages: URL[] = [];
  const grants: string[] = [];
  const oauth = new McpOAuth({
    storage: {
      read: (key) => records.get(key) ?? null,
      write: (key, value) => Effect.sync(() => void records.set(key, value)),
      clear: (key) => Effect.sync(() => void records.delete(key)),
    },
    lookup,
    redirectUrl,
    openExternal: async (url) => void pages.push(new URL(url)),
    googleSignIn: {
      clientId: "test",
      usage: new GoogleMcpUsage(),
      prepare: () => Effect.void,
      broker: async (request) => {
        grants.push(request.grant);
        return Response.json({
          access_token: `test-${grants.length}`,
          refresh_token: "example",
          token_type: "Bearer",
          expires_in: 3600,
        });
      },
    },
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0]) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      assert.ok(url.pathname.startsWith("/.well-known/"));
      if (scenario === "network error") throw new TypeError("fetch failed");
      if (scenario === "resource at root" && url.pathname.endsWith("/mcp/v1"))
        return new Response(null, { status: 404 });
      if (url.origin === new URL(gmail).origin && scenario !== "missing resource")
        return Response.json({ resource: gmail, authorization_servers: [`${issuer}/`] });
      if (scenario === "issuer unavailable") return new Response(null, { status: 503 });
      if (scenario === "live OpenID" && url.pathname === "/.well-known/openid-configuration")
        return Response.json({
          issuer,
          authorization_endpoint: `${issuer}/discovered`,
          token_endpoint: GOOGLE_TOKEN_ENDPOINT,
          response_types_supported: ["code"],
        });
      return new Response(null, { status: 404 });
    },
    { preconnect: realFetch.preconnect },
  );
  try {
    const attempt = oauth.signIn(gmail);
    assert.ok(attempt);
    if (scenario === "transport") {
      const fetchFn = attempt.watchRegistration(secureOAuthFetch({ resource: gmail, mcpTraffic: true, lookup }));
      assert.equal(await auth(attempt.provider, { serverUrl: gmail, fetchFn }), "REDIRECT");
    } else assert.ok(await runCauseEffect(attempt.begin()));
    const [page] = pages;
    assert.ok(page);
    assert.equal(page.origin, issuer);
    const query = page.searchParams;
    if (scenario === "custom client") {
      assert.equal(query.get("client_id"), "custom");
      assert.notEqual(page.pathname, "/o/oauth2/v2/auth");
      attempt.abandon();
    } else {
      assert.equal(page.pathname, scenario === "live OpenID" ? "/discovered" : "/o/oauth2/v2/auth");
      assert.equal(query.get("redirect_uri"), redirectUrl);
      assert.equal(query.get("scope"), GOOGLE_MCP_SCOPES[gmail]);
      assert.equal(query.get("code_challenge_method"), "S256");
      assert.ok(oauth.receiveAuthorizationCode(query.get("state") ?? "", "test-code"));
      await runCauseEffect(attempt.complete());
      const stored = records.get(gmail);
      assert.ok(stored?.tokens);
      assert.equal(new URL(stored.discovery?.authorizationServerUrl ?? "").origin, issuer);
      if (scenario === "resource at root") assert.equal(stored.discovery?.authorizationServerUrl, `${issuer}/`);
      records.set(gmail, { ...stored, obtainedAt: 0 });
      assert.equal(await runCauseEffect(oauth.accessToken(gmail)), "test-2");
      assert.deepEqual(grants, ["authorization_code", "refresh_token"]);
    }
    return { scenario, path: page.pathname, grants };
  } finally {
    globalThis.fetch = realFetch;
    await runCauseEffect(oauth.close());
  }
}

const results = [];
for (const scenario of cases) results.push(await check(scenario));
const out = resolve(import.meta.dirname, "../.openbot-build/mcp-google-discovery-e2e");
await mkdir(out, { recursive: true });
await writeFile(resolve(out, "report.json"), `${JSON.stringify(results, null, 2)}\n`);
process.stdout.write(`Passed ${results.length} Google discovery checks.\n`);
