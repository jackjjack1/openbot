import { type AcpError, logEntry, serveFakeAcpAgent } from "../acp-agent";

const LOAD_ERRORS: Readonly<Partial<Record<string, (sessionId: string) => AcpError>>> = {
  unsupported: (sessionId) => ({
    code: -32603,
    message: "Internal error",
    data: { details: `Unsupported ACP session: ${sessionId}` },
  }),
  "unsupported-other": () => ({
    code: -32603,
    message: "Internal error",
    data: { details: "Unsupported ACP session: another-session" },
  }),
  "not-found": (sessionId) => ({ code: -32002, message: "Resource not found", data: { uri: sessionId } }),
  "session-not-found": (sessionId) => ({ code: -32002, message: "Resource not found", data: { sessionId } }),
  "session-not-found-other": () => ({
    code: -32002,
    message: "Resource not found",
    data: { sessionId: "another-session" },
  }),
  internal: () => ({ code: -32603, message: "Internal error", data: { details: "database is locked" } }),
  "damaged-store": () => ({
    code: -32603,
    message: "Internal error",
    data: {
      details: "create_acp_agent: Failed to load the resumed session's node headers: database disk image is malformed",
    },
  }),
  "damaged-store-bare": () => ({ code: -32603, message: "Internal error" }),
  "internal-classified": () => ({
    code: -32603,
    message: "Internal error",
    data: { "cognition.ai/errorKind": "internal", "cognition.ai/retryable": true },
  }),
  "unreadable-store": () => ({
    code: -31002,
    message:
      "Invalid Unified session store: 1 validation error for RuntimeStateV3\ncore_plugins.1.capabilities.skills.0.name\n  Value error, skill name must be an Agent Skill name or a Runtime-qualified namespace:name alias [type=value_error, input_value='vibe-security:code-review-changes', input_type=str]",
  }),
  "other-31002": () => ({ code: -31002, message: "Invalid API key. Please check your API key and try again." }),
  "invalid-id": (sessionId) => ({
    code: -32603,
    message: "Internal error",
    data: { details: invalidSessionIdentifier(sessionId) },
  }),
  "invalid-id-other": () => ({
    code: -32603,
    message: "Internal error",
    data: { details: invalidSessionIdentifier("another-session") },
  }),
  "unknown-id": (sessionId) => ({ code: -32602, message: `Session not found: ${sessionId}` }),
  "unknown-id-other": () => ({ code: -32602, message: "Session not found: another-session" }),
  "model-refused": () => internalError("Could not restore model model-a"),
  "model-refused-then-not-found": (sessionId) => ({ code: -32002, message: "Resource not found", data: { sessionId } }),
  "model-refused-sign-in": () => internalError("Could not restore model model-a: not logged in, run /login"),
  "model-refused-unavailable": () => internalError("Could not load model model-a: 503 Service Unavailable"),
  "model-refused-usage-limit": () => internalError("Could not restore model model-a: you have hit your usage limit"),
  "model-refused-locked": () => internalError("Could not restore model model-a: database is locked"),
  "model-refused-disk": () => internalError("Could not restore model model-a: No space left on device"),
  "model-refused-mcp": () => internalError("Could not restore model model-a: MCP server files failed to start"),
  "session-refused-locked": () => internalError("Failed to load session: database is locked"),
  "model-refused-disk-full": () => internalError("Could not restore model model-a: database or disk is full"),
  "model-refused-mcp-connect": () =>
    internalError("Could not restore model model-a: failed to connect to MCP server files"),
  "model-refused-tagged": () => internalError("Could not restore model qwen3:8b."),
  "model-refused-because": () => internalError("Could not restore model model-a because the database is locked"),
  "model-refused-parenthesis": () => internalError("Failed to load model model-a (503 Service Unavailable)"),
  "model-refused-in-message": () => ({ code: -32603, message: "Internal error: Could not restore model model-a" }),
  "model-refused-alias": () => internalError("Could not restore model opus"),
  "model-list-failed": () => internalError("Failed to load model list"),
};

function invalidSessionIdentifier(sessionId: string): string {
  return `Invalid session identifier "${sessionId}".\n  Searched for sessions in /workspace/.chats.\n  Use --list-sessions to see available sessions.`;
}

function internalError(details: string): AcpError {
  return { code: -32603, message: "Internal error", data: { details } };
}

const FIRST_LOAD_ERRORS: Readonly<Partial<Record<string, () => AcpError>>> = {
  "model-refused-once": () => internalError("Could not restore model model-a"),
  "model-refused-then-not-found": () => internalError("Could not restore model model-a"),
};

const mode = process.env.FAKE_LOAD_ERROR ?? "";
let sessions = 0;
let loads = 0;
serveFakeAcpAgent(
  {
    initialize: (request, peer) =>
      peer.reply(request, {
        protocolVersion: 1,
        agentInfo: { name: "fake", version: "1.0.0" },
        agentCapabilities: { loadSession: true },
      }),
    "session/new": (request, peer) => {
      sessions += 1;
      peer.reply(request, { sessionId: `s-${process.pid}-${sessions}` });
    },
    "session/load": (request, peer) => {
      loads += 1;
      const firstError = loads === 1 ? FIRST_LOAD_ERRORS[mode] : undefined;
      const error = LOAD_ERRORS[mode];
      if (firstError) peer.fail(request, firstError());
      else if (error) peer.fail(request, error(request.params.sessionId ?? ""));
      else peer.reply(request, {});
    },
  },
  { onRequest: (request) => logEntry({ method: request.method, sessionId: request.params.sessionId ?? null }) },
);
