import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { createOpenBotLogger, redactText, registerSecretValue, replaceSecretValueGroup } from "@openbot/logging";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withTransaction } from "../database/sqlite-transaction";
import { runCauseEffect } from "../effect-boundary";
import { mcpModelTextValues, modelTextMask } from "../mcp-redaction";
import { McpServerStore } from "../mcp-server-store";
import { OpenBotDatabase } from "../openbot-database";
import { NO_PROVIDER_CREDENTIALS } from "../provider-drivers";
import { McpGateway } from "./mcp-gateway";
import { ReplyMask } from "./reply-mask";

const OWNER = { agentId: "agent", threadId: "thread", turnId: "turn" };

function shop(value: string, changes: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: "",
    name: "Shop",
    transport: "stdio",
    enabled: true,
    command: "shop-mcp",
    args: [],
    env: [{ key: "SHOP_LABEL", value }],
    envPassthrough: [],
    workingDirectory: "",
    url: "",
    headers: [],
    ...changes,
  };
}

let folder: string;
let database: OpenBotDatabase;
let store: McpServerStore;
let gateway: McpGateway;
let replies: ReplyMask;
let messages: number;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "openbot-model-text-mask-"));
  database = new OpenBotDatabase(folder);
  await runCauseEffect(database.initialize());
  store = new McpServerStore(
    database,
    createOpenBotLogger("mcp-server-store", () => undefined),
  );
  gateway = new McpGateway({
    servers: store,
    credentials: NO_PROVIDER_CREDENTIALS,
    computerUseMcpServer: () => null,
    logger: createOpenBotLogger("mcp-gateway", () => undefined),
    hooks: { emitError: () => undefined, refreshAllAgentRuntimes: () => Effect.void },
  });
  replies = new ReplyMask(() => gateway.modelTextMask());
  messages = 0;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  replaceSecretValueGroup("model-text-mask-test", []);
  database.close();
  await rm(folder, { recursive: true, force: true });
});

function nextDelta(text: string): string {
  messages += 1;
  const id = `message-${messages}`;
  const delta = `${text} and more words follow here `;
  const shown = replies.append(OWNER, id, "", delta);
  const fresh = new ReplyMask(() =>
    modelTextMask([...mcpModelTextValues(store.list()), ...gateway.handoffLog().modelTextValues()]),
  );
  expect(shown).toBe(fresh.append(OWNER, id, "", delta));
  return shown;
}

describe("the reply mask between two deltas", () => {
  it("is kept while no secret source changes", () => {
    store.save(shop("magpie-77"));
    const mask = gateway.modelTextMask();
    expect(gateway.modelTextMask()).toBe(mask);
    gateway.enabled();
    const recorded = gateway.modelTextMask();
    expect(recorded).not.toBe(mask);
    gateway.enabled();
    expect(gateway.modelTextMask()).toBe(recorded);
  });

  it("follows an app that is added, changed, turned off, turned on and removed", () => {
    expect(nextDelta("magpie-77")).toContain("magpie-77");
    const saved = store.save(shop("magpie-77"));
    expect(nextDelta("magpie-77")).not.toContain("magpie-77");
    store.save(shop("heron-88", { id: saved.id }));
    expect(nextDelta("heron-88")).not.toContain("heron-88");
    expect(nextDelta("magpie-77")).toContain("magpie-77");
    const enabled = gateway.modelTextMask();
    store.setEnabled(saved.id, false);
    expect(gateway.modelTextMask()).not.toBe(enabled);
    expect(nextDelta("heron-88")).not.toContain("heron-88");
    store.setEnabled(saved.id, true);
    expect(nextDelta("heron-88")).not.toContain("heron-88");
    store.remove(saved.id);
    expect(nextDelta("heron-88")).toContain("heron-88");
  });

  it("reads the rows again after the catalog rows are converted", () => {
    store.save(
      shop("magpie-77", {
        name: "linear",
        command: "npx",
        args: ["-y", "mcp-remote@latest", "https://mcp.linear.app/sse"],
      }),
    );
    const mask = gateway.modelTextMask();
    expect(store.migrateCatalogRows()).toBe(1);
    expect(gateway.modelTextMask()).not.toBe(mask);
    expect(nextDelta("magpie-77")).not.toContain("magpie-77");
  });

  it("follows a value that is handed to an agent and keeps it after the app is removed", () => {
    expect(nextDelta("bearer-osprey")).toContain("bearer-osprey");
    gateway.handoffLog().recordSecret("bearer-osprey");
    expect(nextDelta("bearer-osprey")).not.toContain("bearer-osprey");
    expect(nextDelta("kestrel-99")).toContain("kestrel-99");
    gateway.record([shop("kestrel-99")]);
    expect(nextDelta("kestrel-99")).not.toContain("kestrel-99");
    const saved = store.save(shop("magpie-77"));
    gateway.enabled();
    store.remove(saved.id);
    expect(nextDelta("magpie-77")).not.toContain("magpie-77");
  });

  it("follows an inherited environment variable and registers its new secret", () => {
    vi.stubEnv("SHOP_REGION", "plover-11");
    vi.stubEnv("SHOP_API_KEY", undefined);
    store.save(shop("magpie-77", { envPassthrough: ["SHOP_REGION", "SHOP_API_KEY"] }));
    expect(nextDelta("plover-11")).not.toContain("plover-11");
    vi.stubEnv("SHOP_REGION", "curlew-22");
    expect(nextDelta("curlew-22")).not.toContain("curlew-22");
    expect(nextDelta("plover-11")).toContain("plover-11");
    expect(redactText("dunlin-33-key")).toContain("dunlin-33-key");
    vi.stubEnv("SHOP_API_KEY", "dunlin-33-key");
    gateway.modelTextMask();
    expect(redactText("dunlin-33-key")).not.toContain("dunlin-33-key");
    expect(nextDelta("dunlin-33-key")).not.toContain("dunlin-33-key");
  });

  it("follows a profile variable that starts or stops being the user's own", () => {
    vi.stubEnv("USERNAME", undefined);
    store.save(shop("magpie-77", { env: [{ key: "USERNAME", value: "dotterel-44" }] }));
    expect(nextDelta("dotterel-44")).not.toContain("dotterel-44");
    vi.stubEnv("USERNAME", "dotterel-44");
    expect(nextDelta("dotterel-44")).toContain("dotterel-44");
    vi.stubEnv("USERNAME", "somebody");
    expect(nextDelta("dotterel-44")).not.toContain("dotterel-44");
  });

  it("follows a change inside a transaction and its rollback", () => {
    const saved = store.save(shop("magpie-77"));
    nextDelta("magpie-77");
    expect(() =>
      withTransaction(database.connection, () => {
        store.save(shop("heron-88", { id: saved.id }));
        expect(nextDelta("heron-88")).not.toContain("heron-88");
        throw new Error("roll back");
      }),
    ).toThrow("roll back");
    expect(nextDelta("magpie-77")).not.toContain("magpie-77");
    expect(nextDelta("heron-88")).toContain("heron-88");
  });

  it("follows a second store on the same database and a write of another connection", () => {
    const saved = store.save(shop("magpie-77"));
    nextDelta("magpie-77");
    new McpServerStore(database).save(shop("heron-88", { id: saved.id }));
    expect(nextDelta("heron-88")).not.toContain("heron-88");
    const other = new DatabaseSync(join(folder, "openbot.db"));
    try {
      other
        .prepare("UPDATE projection_mcp_servers SET env_json = ?")
        .run(JSON.stringify([{ key: "SHOP_LABEL", value: "avocet-55" }]));
    } finally {
      other.close();
    }
    expect(nextDelta("avocet-55")).not.toContain("avocet-55");
    expect(nextDelta("heron-88")).toContain("heron-88");
  });

  it("follows a registered secret and holds back its words with a kept mask", () => {
    store.save(shop("magpie-77"));
    const mask = gateway.modelTextMask();
    const before = mask.holdBack;
    replaceSecretValueGroup("model-text-mask-test", [{ values: ["a saved secret of several words"] }]);
    expect(gateway.modelTextMask()).toBe(mask);
    expect(mask.holdBack).toBeGreaterThan(before);
    expect(nextDelta("a saved secret of several words")).not.toContain("several words");
    replaceSecretValueGroup("model-text-mask-test", []);
    expect(mask.holdBack).toBe(before);
    expect(nextDelta("a saved secret of several words")).toContain("several words");
    registerSecretValue("sanderling-66-key");
    expect(nextDelta("sanderling-66-key")).not.toContain("sanderling-66-key");
  });
});
