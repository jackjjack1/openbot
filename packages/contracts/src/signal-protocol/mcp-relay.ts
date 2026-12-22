export const MCP_RELAY_CAPABILITY = "mcp-relay-v1";

export const MCP_RELAY_PATH = "/v1/mcp";

export const MCP_RELAY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

export const MCP_RELAY_REQUEST_BYTES_LIMIT = 512 * 1024;

export const MCP_RELAY_RESPONSE_BYTES_LIMIT = 1536 * 1024;

export const MCP_RELAY_CHUNK_BYTES_LIMIT = 36 * 1024;

export const MCP_RELAY_HOST_TIMEOUT_MS = 45_000;

export const MCP_RELAY_PENDING_PER_HOST = 16;

export const MCP_RELAY_HOST_STATUSES = [200, 202, 400, 401, 404, 413, 500, 502, 503] as const;

export type McpRelayHostStatus = (typeof MCP_RELAY_HOST_STATUSES)[number];
