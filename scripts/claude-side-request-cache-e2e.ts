import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentModelOption } from "@openbot/contracts/ipc";
import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { isRecord } from "../src/backend/protocol";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-side-request-cache-e2e");
const HOME = join(OUT, "home");
const MODEL: AgentModelOption = {
  provider: "claude",
  id: "claude-haiku-5-5",
  name: "Haiku",
  description: "",
  defaultReasoningEffort: "low",
  supportedReasoningEfforts: ["low"],
};
const SCHEMA: DynamicRecord = {
  type: "object",
  properties: { done: { type: "boolean" } },
  required: ["done"],
};

const cacheMarkers = (value: unknown): number => {
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + cacheMarkers(item), 0);
  if (!isRecord(value)) return 0;
  return (value.cache_control ? 1 : 0) + cacheMarkers(Object.values(value));
};

let markers: number[] = [];
const api = createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    if (request.method === "POST" && new URL(request.url ?? "/", "http://localhost").pathname === "/v1/messages")
      markers.push(cacheMarkers(JSON.parse(raw)));
    response.statusCode = 400;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Stand-in." } }));
  });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const address = api.address();
process.env.OPENBOT_CLAUDE_PATH =
  process.env.OPENBOT_E2E_CLAUDE_CLI ?? process.env.OPENBOT_CLAUDE_PATH ?? join(homedir(), ".local", "bin", "claude");
process.env.HOME = HOME;
process.env.CLAUDE_CONFIG_DIR = join(HOME, ".claude");
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-e2e";
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });

const { generateTextWithoutTools } = await import("../src/backend/agent/profile-generation");
const { ClaudeAgentClient } = await import("../src/backend/claude-client");
const { resolveClaudeCli } = await import("../src/backend/cli");
const { runCauseEffect } = await import("../src/backend/effect-boundary");

const CASES = [
  { name: "one text request", mode: "text", schema: null, cached: false },
  { name: "structured answer", mode: "text", schema: SCHEMA, cached: true },
  { name: "meeting", mode: "meet", schema: null, cached: true },
] as const;

const results: { name: string; expectsCache: boolean; markers: number[]; passed: boolean }[] = [];
const cli = await runCauseEffect(resolveClaudeCli());
for (const testCase of CASES) {
  markers = [];
  await runCauseEffect(
    generateTextWithoutTools(
      new ClaudeAgentClient(cli, undefined, undefined, 30_000),
      MODEL,
      "Is the work done?",
      undefined,
      undefined,
      testCase.mode,
      [],
      testCase.schema,
    ),
  ).catch(() => undefined);
  results.push({
    name: testCase.name,
    expectsCache: testCase.cached,
    markers,
    passed: markers.length > 0 && markers.every((count) => count > 0 === testCase.cached),
  });
}
api.close();
const report = { date: new Date().toISOString(), claude: cli.version, results };
writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exit(results.every((result) => result.passed) ? 0 : 1);
