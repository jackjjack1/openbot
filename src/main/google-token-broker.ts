import { GOOGLE_CLIENT_ID_PATTERN, GOOGLE_OAUTH_TOKEN_PATH } from "@openbot/contracts/signal-protocol/google-oauth";
import type { GoogleSignIn, GoogleTokenBroker } from "../backend/google-mcp-sign-in";
import { GoogleMcpUsage } from "../backend/google-mcp-usage";
import type { GoogleHost } from "./google-host";

const GOOGLE_CLIENT_ID = "377728991172-kkk4955ok8li6dbav7al3pdu3cs55nft.apps.googleusercontent.com";

export function googleSignIn(host: GoogleHost, env: NodeJS.ProcessEnv = process.env): GoogleSignIn | null {
  const clientId = env.OPENBOT_GOOGLE_CLIENT_ID?.trim() || GOOGLE_CLIENT_ID;
  if (!GOOGLE_CLIENT_ID_PATTERN.test(clientId)) return null;
  return { clientId, broker: googleTokenBroker(host), prepare: host.prepare, usage: new GoogleMcpUsage() };
}

function googleTokenBroker(host: GoogleHost): GoogleTokenBroker {
  return async (request, signal) => {
    const ticket = await host.ticket(signal).catch((failure: unknown) => {
      signal.throwIfAborted();
      throw failure;
    });
    signal.throwIfAborted();
    return fetch(googleTokenUrl(ticket.signalUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${ticket.ticket}`,
      },
      body: JSON.stringify(request),
      redirect: "error",
      signal,
    });
  };
}

function googleTokenUrl(signalUrl: string): string {
  const url = new URL(signalUrl);
  url.protocol = url.protocol === "ws:" ? "http:" : "https:";
  url.pathname = GOOGLE_OAUTH_TOKEN_PATH;
  url.search = "";
  url.hash = "";
  return url.toString();
}
