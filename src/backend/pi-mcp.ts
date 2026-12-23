import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMPUTER_USE_MCP_SERVER_NAME } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { LocalMcpSession } from "./local-mcp-bridge";
import type { ClaudeMcpServer } from "./mcp-provider-shapes";
import { isInheritedProfileValue } from "./mcp-redaction";
import { type StdioMcpRelay, startStdioMcpRelay } from "./mcp-stdio-relay";
import { OPENBOT_DYNAMIC_TOOLS } from "./openbot-tools";
import { COMPUTER_USE_GUIDE_URI, PI_OPENBOT_TOOL_PREFIX, piMcpServerName } from "./pi-mcp-names";
import { providerCall } from "./provider-client-effects";

export const PI_PREPARED_COMPACTION_COMMAND = "openbot-prepared-compaction";
export const PI_STOP_RESTORE_WAIT_COMMAND = "openbot-stop-tool-restore";

const PI_EMPTY_TOOL_SEARCH_NOTE =
  "This search does not show tools that an earlier search loaded. Those tools stay loaded: call them by their names. When no search loaded the tool that you need, search again with other words.";

const PI_LOADED_MCP_TOOLS_NOTE =
  "OpenBot tools do not run the tools of your MCP servers, so none ran. These are loaded now. Call them directly in your next step, by these exact names:";
const PI_LOADED_MCP_TOOLS_LIMIT = 8;
const PI_MCP_CONNECT_WAIT_MS = 5_000;

const LOAD_NAMED_MCP_TOOLS = String.raw`
  const words = (text) => String(text ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const plainName = (text) => words(text).join("_").replace(/^mcp_/u, "");
  const strings = (...values) => values.flat().filter((value) => typeof value === "string");
  const declarable = (schema) => {
    if (Array.isArray(schema)) return schema.every(declarable);
    if (typeof schema !== "object" || schema === null) return true;
    return Object.entries(schema).every(([key, value]) => {
      if (key === "properties" && typeof value === "object" && value !== null && !Array.isArray(value))
        return Object.entries(value).every(([name, property]) => /^[a-zA-Z0-9_.-]{1,64}$/u.test(name) && declarable(property));
      return ["const", "enum", "default", "examples"].includes(key) || declarable(value);
    });
  };
  const deferredMcpServers = globalThis[slot]
    .filter(({ config }) => config.exposure === "deferred")
    .map(({ name, config }) => ({
      prefix: "mcp__" + name + "__",
      id: name.replace(/^openbot_/u, ""),
      names: [plainName(name), plainName(config.description)].filter(Boolean),
      words: words(config.description),
    }));
  const mcpToolRequest = (openBotTool, input) => {
    const called = openBotTool === "tool_call" ? strings(input.name ?? input.tool) : [];
    const described = openBotTool === "tool_describe" ? strings(input.names, input.name, input.tool) : [];
    const names = [...called, ...described].map(plainName);
    const search = openBotTool === "tool_search" ? input : names.includes("tool_search") ? input.arguments : undefined;
    const terms = new Set(strings(search?.query, search?.queries).flatMap(words));
    const searched = ({ id, words }) => terms.has(id) || (words.length > 0 && words.every((word) => terms.has(word)));
    const servers = deferredMcpServers.filter(
      (server) => searched(server) || server.names.some((name) => names.some((asked) => asked.startsWith(name + "_"))),
    );
    const find = () => {
      const active = pi.getActiveTools();
      const found = servers.flatMap((server) => {
        const topics = [...terms].filter((term) => term !== server.id && !server.words.includes(term));
        const matches = (text) => topics.filter((term) => words(text).includes(term)).length;
        const asked = (ownName, cut) =>
          server.names.some((name) =>
            names.some((given) => (cut ? given.startsWith(name + "_" + ownName) : given === name + "_" + ownName)),
          );
        const tools = pi.getAllTools().flatMap((tool) => {
          if (!tool.name.startsWith(server.prefix) || tool.exposure !== "deferred" || !declarable(tool.parameters)) return [];
          const ownName = tool.name.slice(server.prefix.length);
          const cut = tool.name.length === 64 && /_[0-9a-f]{8}$/u.test(ownName);
          const named = asked(words(cut ? ownName.slice(0, -9) : ownName).join("_"), cut);
          if (!named && !searched(server) && !asked("tool_search", false)) return [];
          return [{ name: tool.name, named, rank: 3 * matches(ownName) + matches(tool.description), active: active.includes(tool.name) }];
        });
        const best = tools.filter(({ named, rank }) => named || rank > 0);
        return best.length > 0 ? best : tools;
      });
      return found
        .sort((left, right) => right.named - left.named || right.rank - left.rank || left.active - right.active)
        .slice(0, ${PI_LOADED_MCP_TOOLS_LIMIT})
        .map(({ name }) => name);
    };
    return { servers, find };
  };
  const connected = async (servers, signal, waitMs) => {
    const pending = (pi.getPendingNamespaces?.() ?? []).filter(({ namespace }) =>
      servers.some(({ prefix }) => prefix === namespace.name + "__"),
    );
    if (pending.length === 0) return;
    let timer;
    await Promise.race([
      Promise.allSettled(pending.map(({ ready }) => ready)),
      new Promise((resolve) => {
        timer = setTimeout(resolve, waitMs);
        signal?.addEventListener("abort", resolve, { once: true });
      }),
    ]);
    clearTimeout(timer);
  };
  pi.on("tool_result", async (event, ctx) => {
    if (!event.toolName.startsWith(${JSON.stringify(PI_OPENBOT_TOOL_PREFIX)})) return undefined;
    const openBotTool = event.toolName.slice(${PI_OPENBOT_TOOL_PREFIX.length});
    if (!["tool_search", "tool_describe", "tool_call"].includes(openBotTool)) return undefined;
    if (openBotTool === "tool_call" && !event.isError) return undefined;
    const { servers, find } = mcpToolRequest(openBotTool, event.input ?? {});
    await connected(servers, ctx.signal, ${PI_MCP_CONNECT_WAIT_MS});
    const names = find();
    if (names.length === 0) return undefined;
    const active = pi.getActiveTools();
    const added = names.filter((name) => !active.includes(name));
    if (added.length > 0) pi.setActiveTools([...active, ...added]);
    const note = { type: "text", text: ${JSON.stringify(PI_LOADED_MCP_TOOLS_NOTE)} + " " + names.join(", ") };
    return { content: openBotTool === "tool_call" ? [note] : [...event.content, note] };
  });
`;
const PI_RESTORED_MCP_WAIT_MS = 10_000;
const PI_RESTORED_MCP_POLL_MS = 100;

const EXTENSION = String.raw`export default function (pi) {
  pi.on("tool_result", (event) => {
    if (event.toolName !== "tool_search" || event.isError) return undefined;
    const empty = event.content.some((part) => part.type === "text" && part.text?.trim() === "No matching tools found.");
    const note = empty ? ${JSON.stringify(`${PI_EMPTY_TOOL_SEARCH_NOTE} ${piToolSearchNote()}`)} : ${JSON.stringify(piToolSearchNote())};
    return { content: [...event.content, { type: "text", text: note }] };
  });
  pi.on("tool_call", (event) => {
    const path = event.toolName === "read" && typeof event.input?.path === "string" ? event.input.path : "";
    if (!/^@?skill:\/\//iu.test(path)) return undefined;
    return { block: true, reason: path.replace(/^@/u, "") + ${JSON.stringify(piSkillReadNote())} };
  });
  const slot = Symbol.for("openbot.pi.mcpServers");
  globalThis[slot] ??= JSON.parse(process.env.OPENBOT_PI_MCP_SERVERS || "[]");
  delete process.env.OPENBOT_PI_MCP_SERVERS;
  for (const server of globalThis[slot]) pi.registerMcpServer(server.name, server.config);
  ${LOAD_NAMED_MCP_TOOLS}
  let restoreChecked = false;
  let toolsLeftByStop = [];
  let stopRequested = false;
  let stopRestoreWait = () => {};
  const restoredTools = (ctx) => {
    const restored = new Set();
    for (const entry of ctx.sessionManager?.getBranch?.() ?? []) {
      if (entry.type === "custom" && entry.customType === ${JSON.stringify(PI_STOP_RESTORE_WAIT_COMMAND)})
        for (const name of strings(entry.data?.tools)) restored.add(name);
      const message = entry.type === "message" ? entry.message : undefined;
      if (message?.role !== "system") continue;
      for (const tool of message.toolsRemoved ?? []) restored.delete(tool.name);
      for (const tool of message.toolsAdded ?? []) restored.add(tool.name);
    }
    return [...restored].filter((name) => deferredMcpServers.some(({ prefix }) => name.startsWith(prefix)));
  };
  const registeredTools = (names) => {
    const registered = new Set(pi.getAllTools().map((tool) => tool.name));
    return names.filter((name) => registered.has(name));
  };
  const restoredToolsConnected = async (names, signal) => {
    if (typeof pi.getPendingNamespaces === "function") {
      const servers = deferredMcpServers.filter(({ prefix }) => names.some((name) => name.startsWith(prefix)));
      return connected(servers, signal, ${PI_RESTORED_MCP_WAIT_MS});
    }
    const deadline = Date.now() + ${PI_RESTORED_MCP_WAIT_MS};
    while (registeredTools(names).length < names.length && Date.now() < deadline && !signal.aborted)
      await new Promise((resolve) => setTimeout(resolve, ${PI_RESTORED_MCP_POLL_MS}));
  };
  pi.registerCommand(${JSON.stringify(PI_STOP_RESTORE_WAIT_COMMAND)}, {
    description: "Stop the wait for the MCP tools of this session",
    handler: async () => {
      stopRequested = true;
      stopRestoreWait();
    },
  });
  pi.on("input", () => {
    stopRequested = false;
  });
  pi.on("before_agent_start", async (_event, ctx) => {
    if (restoreChecked || deferredMcpServers.length === 0 || typeof pi.getAllTools !== "function") return undefined;
    restoreChecked = true;
    const names = restoredTools(ctx);
    if (names.length === 0) return undefined;
    if (!stopRequested) {
      const stop = new AbortController();
      stopRestoreWait = () => stop.abort();
      await restoredToolsConnected(names, stop.signal);
      stopRestoreWait = () => {};
    }
    if (stopRequested) {
      restoreChecked = false;
      toolsLeftByStop = names;
      return undefined;
    }
    const active = pi.getActiveTools();
    const added = registeredTools(names).filter((name) => !active.includes(name));
    if (added.length > 0) pi.setActiveTools([...active, ...added]);
    return undefined;
  });
  pi.on("agent_start", (_event, ctx) => {
    if (toolsLeftByStop.length > 0) ctx.abort();
  });
  pi.on("agent_end", () => {
    if (toolsLeftByStop.length === 0) return;
    pi.appendEntry(${JSON.stringify(PI_STOP_RESTORE_WAIT_COMMAND)}, { tools: toolsLeftByStop });
    toolsLeftByStop = [];
  });
  const workspace = Symbol.for("openbot.pi.workspace");
  pi.on("project_trust", (event) => {
    globalThis[workspace] ??= event.cwd;
    return { trusted: event.cwd === globalThis[workspace] ? "yes" : "undecided" };
  });
  const piDocs = (message) =>
    message.role === "system" && message.sections?.docs?.startsWith?.("<docs>\nPi documentation (read only when ");
  pi.on("context_with_system", (event) => {
    if (!event.messages.some(piDocs)) return undefined;
    const messages = event.messages.flatMap((message, index) => {
      if (!piDocs(message)) return [message];
      const { docs, ...sections } = message.sections;
      const empty = Object.keys(sections).length === 0 && !message.content?.length && !message.toolsAdded && !message.toolsRemoved;
      return index > 0 && empty ? [] : [{ ...message, sections }];
    });
    return { messages };
  });
  let prepared;
  const forgetPrepared = () => {
    prepared = undefined;
  };
  pi.registerCommand(${JSON.stringify(PI_PREPARED_COMPACTION_COMMAND)}, {
    description: "Keep a compaction that OpenBot prepared on a copy of this session",
    handler: async (args) => {
      const encoded = args.trim();
      prepared = encoded ? JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) : undefined;
    },
  });
  pi.on("session_compact", forgetPrepared);
  pi.on("model_select", (event) => {
    if (prepared && event.model?.provider + "/" + event.model?.id !== prepared.model) forgetPrepared();
  });
  pi.on("session_shutdown", forgetPrepared);
  pi.on("session_before_compact", (event, ctx) => {
    const ready = prepared;
    if (!ready || event.customInstructions) return undefined;
    if (ctx.model?.provider + "/" + ctx.model?.id !== ready.model) return undefined;
    if (ctx.sessionManager?.getSessionFile?.() !== ready.sessionFile) return undefined;
    const entries = event.branchEntries ?? [];
    const leaf = entries.findIndex((entry) => entry.id === ready.leafId);
    const kept = entries.findIndex((entry) => entry.id === ready.firstKeptEntryId);
    if (leaf < 0 || kept < 0 || kept > leaf) return undefined;
    if (entries.slice(leaf + 1).some((entry) => entry.type === "compaction" || entry.type === "context_edit")) return undefined;
    const tokensBefore = event.preparation?.tokensBefore;
    if (!Number.isFinite(tokensBefore)) return undefined;
    const after = ready.estimatedTokensAfter + Math.max(0, tokensBefore - ready.tokensBefore);
    if (!(after < ready.limitTokens)) return undefined;
    return {
      compaction: {
        summary: ready.summary,
        firstKeptEntryId: ready.firstKeptEntryId,
        tokensBefore,
        usage: ready.usage,
        details: ready.details,
      },
    };
  });
}
`;

const PI_SEARCH_ONLY_OPENBOT_TOOLS = ["request_api_key", "suggest_marketplace_app", "show_setting"] as const;

function piToolSearchNote(): string {
  return `This search loads only the tools of the servers in <mcp_servers>. It never finds OpenBot or browser tools: find them with ${PI_OPENBOT_TOOL_PREFIX}tool_search, and run them with ${PI_OPENBOT_TOOL_PREFIX}tool_call.`;
}

function piSkillReadNote(): string {
  return ` is an MCP resource, not a file, so read cannot open it. Load read_mcp_resource with tool_search, then call it with this uri and the server that lists it. The Computer Use guide ${COMPUTER_USE_GUIDE_URI} is on server ${piMcpServerName("external", COMPUTER_USE_MCP_SERVER_NAME)}.`;
}

const PI_MCP_ATTENTION = "MCP servers need attention:";
const PI_MCP_ATTENTION_LINE = /^\s+(\S+): (?:failed(?:: (.*))?|(needs sign-in))$/u;

export interface PiMcpStartFailure {
  name: string;
  status: "failed";
  error: string;
  failureReason?: "reauthenticationRequired";
}

export function piMcpServerKeys(servers: Readonly<Record<string, ClaudeMcpServer>>): ReadonlyMap<string, string> {
  return new Map(Object.keys(servers).map((name) => [piMcpServerName("external", name), name]));
}

export function piMcpStartFailures(message: string, keys: ReadonlyMap<string, string>): PiMcpStartFailure[] {
  if (!message.startsWith(PI_MCP_ATTENTION)) return [];
  return message.split("\n").flatMap((line): PiMcpStartFailure[] => {
    const match = PI_MCP_ATTENTION_LINE.exec(line);
    const name = match?.[1] ? keys.get(match[1]) : undefined;
    if (!match || !name) return [];
    if (match[3]) return [{ name, status: "failed", error: "", failureReason: "reauthenticationRequired" }];
    return [{ name, status: "failed", error: match[2] ?? "" }];
  });
}

export interface PiMcpExtension {
  path: string;
  environment: Record<string, string>;
  secrets: string[];
  close: () => Effect.Effect<void, import("./provider-client-effects").ProviderClientOperationError>;
}

export interface PiStdioRelayOptions {
  environment: Record<string, string>;
  cwd: string;
}

export const createPiMcpExtension = Effect.fn("PiMcp.createExtension")(function* (
  servers: Record<string, ClaudeMcpServer>,
  local: LocalMcpSession,
  directory?: string,
  relay?: PiStdioRelayOptions,
) {
  const root = directory ?? tmpdir();
  yield* providerCall(() => mkdir(root, { recursive: true, mode: 0o700 }));
  const folder = yield* providerCall(() => mkdtemp(join(root, "openbot-pi-")));
  const path = join(folder, "mcp.mjs");
  const environment: Record<string, string> = {};
  const secrets: string[] = [];
  let count = 0;
  const values = (pairs: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(pairs).map(([key, value]) => {
        if (value === "") return [key, ""];
        const variable = `OPENBOT_PI_MCP_VALUE_${count++}`;
        if (!isInheritedProfileValue(key, value)) secrets.push(value);
        environment[variable] = value;
        return [key, `\${${variable}}`];
      }),
    );
  const relays: StdioMcpRelay[] = [];
  const closeRelays = Effect.suspend(() => Effect.forEach(relays, (started) => started.close(), { discard: true }));
  const entries = yield* Effect.forEach(Object.entries(servers), ([name, server]) =>
    Effect.gen(function* () {
      if (server.type === "http")
        return {
          name: piMcpServerName("external", name),
          config: { ...server, headers: values(server.headers), exposure: "deferred", description: name },
        };
      if (!relay)
        return {
          name: piMcpServerName("external", name),
          config: { ...server, env: values(server.env), exposure: "deferred", description: name },
        };
      const started = yield* startStdioMcpRelay({
        command: server.command,
        args: server.args,
        env: { ...relay.environment, ...server.env },
        cwd: server.cwd ?? relay.cwd,
      });
      relays.push(started);
      return {
        name: piMcpServerName("external", name),
        config: {
          type: "http",
          url: started.url,
          headers: values({ Authorization: `Bearer ${started.token}` }),
          exposure: "deferred",
          description: name,
        },
      };
    }),
  ).pipe(Effect.onError(() => closeRelays.pipe(Effect.orDie)));
  const bridge = local.servers.map((server) => ({
    name: piMcpServerName("local", server.name),
    config: {
      url: server.url,
      headers: values(Object.fromEntries(server.headers.map(({ name, value }) => [name, value]))),
      exposure: "direct",
      ...(server.name === OPENBOT_DYNAMIC_TOOLS.name
        ? { toolExposure: Object.fromEntries(PI_SEARCH_ONLY_OPENBOT_TOOLS.map((tool) => [tool, "hidden"])) }
        : {}),
    },
  }));
  environment.OPENBOT_PI_MCP_SERVERS = JSON.stringify([...entries, ...bridge]);
  yield* providerCall(() => writeFile(path, EXTENSION, { mode: 0o600 })).pipe(
    Effect.onError(() =>
      Effect.andThen(
        closeRelays,
        providerCall(() => rm(folder, { recursive: true, force: true })),
      ).pipe(Effect.orDie),
    ),
  );
  return {
    path,
    environment,
    secrets,
    close: () =>
      Effect.andThen(
        closeRelays,
        providerCall(() => rm(folder, { recursive: true, force: true })),
      ),
  } satisfies PiMcpExtension;
});
