import { INPUT_LIMITS } from "./input-limits";
import { mcpConfigErrors } from "./ipc-mcp-servers";
import { parseJsonObject } from "./json-value";
import { isDynamicRecord } from "./runtime-values";

export const OPENBOT_MCP_INSTALL_ORIGIN = "https://openbot.run";
export const OPENBOT_MCP_INSTALL_PATH = "/mcp/install";
export const OPENBOT_MCP_INSTALL_HOST = "mcp";
export const OPENBOT_MCP_INSTALL_CUSTOM_PATH = "/install";
export const MCP_INSTALL_NAME_PARAM = "name";
export const MCP_INSTALL_CONFIG_PARAM = "config";
export const WEB_APP_MCP_INSTALL_NAME_PARAM = "mcpInstallName";
export const WEB_APP_MCP_INSTALL_CONFIG_PARAM = "mcpInstallConfig";

const MAX_CONFIG_PARAM_LENGTH = 8_192;
const HTTP_TYPES = new Set(["http", "streamable-http", "streamableHttp"]);
const SSE_TYPES = new Set(["sse"]);

export interface McpInstallServer {
  name: string;
  url: string;
}

export const MCP_INSTALL_REFUSALS = ["config", "name", "stdio", "transport", "credentials", "url"] as const;

export type McpInstallRefusal = (typeof MCP_INSTALL_REFUSALS)[number];

export type McpInstallRequest =
  | { status: "ready"; server: McpInstallServer }
  | { status: "refused"; reason: McpInstallRefusal; name: string | null };

export function parseMcpInstallUrl(value: string): McpInstallRequest | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const canonical =
    url.protocol === "https:" && url.origin === OPENBOT_MCP_INSTALL_ORIGIN && url.pathname === OPENBOT_MCP_INSTALL_PATH;
  const customScheme =
    url.protocol === "openbot:" &&
    url.hostname === OPENBOT_MCP_INSTALL_HOST &&
    url.pathname === OPENBOT_MCP_INSTALL_CUSTOM_PATH;
  if (!canonical && !customScheme) return null;
  if (url.username !== "" || url.password !== "" || url.port !== "" || url.hash !== "")
    return { status: "refused", reason: "config", name: null };
  return readMcpInstallParams(url.searchParams, MCP_INSTALL_NAME_PARAM, MCP_INSTALL_CONFIG_PARAM);
}

export function mcpInstallFromWebAppSearch(search: string): McpInstallRequest | null {
  const params = new URLSearchParams(search);
  if (!params.has(WEB_APP_MCP_INSTALL_CONFIG_PARAM) && !params.has(WEB_APP_MCP_INSTALL_NAME_PARAM)) return null;
  return readMcpInstallParams(params, WEB_APP_MCP_INSTALL_NAME_PARAM, WEB_APP_MCP_INSTALL_CONFIG_PARAM);
}

export function createMcpInstallShareUrl(server: McpInstallServer): string {
  return `${OPENBOT_MCP_INSTALL_ORIGIN}${OPENBOT_MCP_INSTALL_PATH}?${installQuery(server, MCP_INSTALL_NAME_PARAM, MCP_INSTALL_CONFIG_PARAM)}`;
}

export function createOpenBotMcpInstallUrl(server: McpInstallServer): string {
  return `openbot://${OPENBOT_MCP_INSTALL_HOST}${OPENBOT_MCP_INSTALL_CUSTOM_PATH}?${installQuery(server, MCP_INSTALL_NAME_PARAM, MCP_INSTALL_CONFIG_PARAM)}`;
}

export function createWebAppMcpInstallPath(server: McpInstallServer): string {
  return `/app?${installQuery(server, WEB_APP_MCP_INSTALL_NAME_PARAM, WEB_APP_MCP_INSTALL_CONFIG_PARAM)}`;
}

export function isMcpInstallRequest(value: unknown): value is McpInstallRequest {
  if (!isDynamicRecord(value)) return false;
  if (value.status === "ready") {
    const server = value.server;
    return isDynamicRecord(server) && checkServer(server.name, server.url) !== null;
  }
  return (
    value.status === "refused" &&
    MCP_INSTALL_REFUSALS.some((reason) => reason === value.reason) &&
    (value.name === null || (typeof value.name === "string" && value.name.length <= INPUT_LIMITS.mcpServerName))
  );
}

function installQuery(server: McpInstallServer, nameParam: string, configParam: string): string {
  const checked = checkServer(server.name, server.url);
  if (!checked) throw new Error("The MCP server cannot go in an install link.");
  const params = new URLSearchParams();
  params.set(nameParam, checked.name);
  params.set(configParam, encodeBase64(JSON.stringify({ type: "http", url: checked.url })));
  return params.toString();
}

function readMcpInstallParams(params: URLSearchParams, nameParam: string, configParam: string): McpInstallRequest {
  const names = params.getAll(nameParam);
  const configs = params.getAll(configParam);
  const rawName = names.length === 1 ? (names[0] ?? "").trim() : "";
  const shownName = rawName && rawName.length <= INPUT_LIMITS.mcpServerName ? rawName : null;
  const refuse = (reason: McpInstallRefusal): McpInstallRequest => ({ status: "refused", reason, name: shownName });
  if (names.length !== 1 || configs.length !== 1) return refuse("config");
  const config = decodeConfig(configs[0] ?? "");
  if (!config || "mcpServers" in config) return refuse("config");
  if ("command" in config || "args" in config) return refuse("stdio");
  if (hasEntries(config.headers) || hasEntries(config.env)) return refuse("credentials");
  const type = config.type ?? config.transport;
  if (type !== undefined && (typeof type !== "string" || !HTTP_TYPES.has(type)))
    return refuse(typeof type === "string" && SSE_TYPES.has(type) ? "transport" : "config");
  if (typeof config.url !== "string") return refuse("url");
  if (!shownName) return refuse("name");
  const server = checkServer(rawName, config.url);
  if (!server) return refuse(isAcceptedUrl(config.url) ? "name" : "url");
  return { status: "ready", server };
}

function checkServer(name: unknown, url: unknown): McpInstallServer | null {
  if (typeof name !== "string" || typeof url !== "string") return null;
  const trimmedName = name.trim();
  const trimmedUrl = url.trim();
  if (!isAcceptedUrl(trimmedUrl)) return null;
  const errors = mcpConfigErrors({
    id: "",
    name: trimmedName,
    transport: "http",
    enabled: true,
    command: "",
    args: [],
    env: [],
    envPassthrough: [],
    workingDirectory: "",
    url: trimmedUrl,
    headers: [],
  });
  return Object.keys(errors).length === 0 ? { name: trimmedName, url: trimmedUrl } : null;
}

function isAcceptedUrl(value: string): boolean {
  if (value.length > INPUT_LIMITS.mcpUrl) return false;
  try {
    const url = new URL(value.trim());
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === "" &&
      url.hash === ""
    );
  } catch {
    return false;
  }
}

function hasEntries(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (Array.isArray(value)) return value.length > 0;
  return !isDynamicRecord(value) || Object.keys(value).length > 0;
}

function decodeConfig(value: string): ReturnType<typeof parseJsonObject> | null {
  if (value.length === 0 || value.length > MAX_CONFIG_PARAM_LENGTH) return null;
  const base64 = value.replaceAll(" ", "+").replaceAll("-", "+").replaceAll("_", "/").replace(/=+$/u, "");
  if (!/^[A-Za-z0-9+/]+$/u.test(base64) || base64.length % 4 === 1) return null;
  try {
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return parseJsonObject(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

function encodeBase64(value: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(value)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
