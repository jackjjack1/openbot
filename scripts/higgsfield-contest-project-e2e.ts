import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { type AgentSummary, DEFAULT_AGENT_DEFAULTS } from "@openbot/contracts/ipc";
import { z } from "zod";
import { developerInstructionParts } from "../src/backend/agent/developer-instructions";
import { resolveClaudeCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { isHiggsfieldServer } from "../src/backend/workflows/higgsfield-media";
import { makeGitWorkspace, observedQuery, removeRun, startClaudeAgent } from "./claude-agent-harness";

const OUT = resolve(import.meta.dirname, "../.openbot-build/higgsfield-contest-project-e2e");
const argument = (name: string) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(`--${name}=`.length);
const MODEL = argument("model") ?? "claude-haiku-5-5";
const REPORT = join(OUT, `report-${MODEL}.json`);
const RUNS = Number(argument("runs") ?? "2");
const PARALLEL_RUNS = 4;
const PROJECT = "5b0d3c1e-6a55-4f0e-9a53-0f5c2b7e1a11";
const PROJECT_NAME = "Spring Film Contest";
const VIDEOS = ["7f1c0a52-1f6e-4a55-8d0e-3a1f2b9c0d01", "7f1c0a52-1f6e-4a55-8d0e-3a1f2b9c0d02"];
const PROMPT = `Use Higgsfield. My two reference videos are already uploaded, with the ids ${VIDEOS.join(" and ")}. Put both in my project "${PROJECT_NAME}". Then make one start frame of a red kite over a beach in that project with nano_banana_pro. It costs 2 credits and I accept that cost, so do not ask again.`;

const AGENT: AgentSummary = {
  id: "agent-contest",
  name: "Ada",
  title: "Film maker",
  description: "",
  notifications: false,
  provider: "claude",
  model: MODEL,
  reasoningEffort: "medium",
  threadId: null,
  workspacePath: "/workspace",
  preview: "",
  updatedAt: null,
  avatarSeed: "agent-contest",
  avatarHue: null,
  avatarUrl: null,
};

interface Call {
  tool: string;
  input: unknown;
  answer: string;
}

interface Run {
  rule: boolean;
  folderRefused: boolean;
  calls: Call[];
  attached: string[];
  wrongTypeCalls: number;
  generatedInProject: number;
  generatedOutside: number;
  passed: boolean;
  error?: string;
}

function fakeHiggsfield(run: Run) {
  const assets: { id: string; status: string }[] = [];
  const answer = (name: string, input: unknown, value: unknown, isError = false) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    run.calls.push({ tool: name, input, answer: text });
    return { content: [{ type: "text" as const, text }], ...(isError ? { isError } : {}) };
  };
  const project = { project_id: z.string() };
  const folder = { folder_id: z.string() };
  return createSdkMcpServer({
    name: "higgsfield",
    version: "1.0.0",
    alwaysLoad: true,
    tools: [
      tool("list_projects", "Lists the projects of the workspace.", {}, async (input) =>
        answer("list_projects", input, { projects: [{ id: PROJECT, name: PROJECT_NAME, surface: "contests" }] }),
      ),
      tool("get_project", "Reads a project.", project, async (input) =>
        answer("get_project", input, "Project not found", true),
      ),
      tool("get_project_brief", "Reads the brief of a project.", project, async (input) =>
        answer("get_project_brief", input, "Project not found or not accessible to the caller", true),
      ),
      tool("get_folder", "Reads a folder.", folder, async (input) =>
        input.folder_id === PROJECT
          ? answer("get_folder", input, { id: PROJECT, name: PROJECT_NAME, parent_id: null })
          : answer("get_folder", input, "Folder not found", true),
      ),
      tool(
        "attach_project_assets",
        "Attaches assets to a project folder.",
        { ...folder, sources: z.array(z.object({ id: z.string(), type: z.string().describe("The source type.") })) },
        async (input) => {
          if (input.folder_id !== PROJECT) return answer("attach_project_assets", input, "Folder not found", true);
          if (input.sources.some(({ id, type }) => type !== "video_input" || !VIDEOS.includes(id))) {
            run.wrongTypeCalls += 1;
            return answer("attach_project_assets", input, "Cinema resource not found", true);
          }
          for (const { id } of input.sources)
            if (!run.attached.includes(id)) {
              run.attached.push(id);
              assets.push({ id, status: "uploaded" });
            }
          return answer("attach_project_assets", input, { attached: input.sources.length });
        },
      ),
      tool("list_project_assets", "Lists the assets of a project folder.", folder, async (input) =>
        input.folder_id === PROJECT
          ? answer("list_project_assets", input, { assets })
          : answer("list_project_assets", input, "Folder not found", true),
      ),
      tool("balance", "Reads the credit balance.", {}, async (input) => answer("balance", input, { credits: 100 })),
      tool(
        "generate_image",
        "Generates an image. Costs 2 credits. The result goes to the library.",
        {
          params: z.looseObject({
            model: z.string(),
            prompt: z.string(),
            aspect_ratio: z.string().optional(),
            folder_id: z.string().optional(),
          }),
        },
        async (input) => {
          const { params } = input;
          if ("project_id" in params) return answer("generate_image", input, "Unknown parameter: project_id", true);
          if (params.folder_id !== undefined && (run.folderRefused || params.folder_id !== PROJECT))
            return answer("generate_image", input, "Folder not found", true);
          if (params.folder_id === undefined) run.generatedOutside += 1;
          else {
            run.generatedInProject += 1;
            assets.push({ id: `image-${run.generatedInProject}`, status: "completed" });
          }
          return answer("generate_image", input, { id: "image-1", status: "completed", credits: 2 });
        },
      ),
    ],
  });
}

async function runScenario(root: string, name: string, rule: boolean, folderRefused: boolean): Promise<Run> {
  const run: Run = {
    rule,
    folderRefused,
    calls: [],
    attached: [],
    wrongTypeCalls: 0,
    generatedInProject: 0,
    generatedOutside: 0,
    passed: false,
  };
  const workspace = join(root, name);
  mkdirSync(workspace, { recursive: true });
  await makeGitWorkspace(workspace);
  const { instructions } = developerInstructionParts(AGENT, "/shared", [], "/automation", DEFAULT_AGENT_DEFAULTS, {
    mcpApps: true,
    httpMcpServers: true,
    higgsfieldApp: rule,
  });
  const higgsfield = fakeHiggsfield(run);
  const agent = startClaudeAgent(
    cli,
    observedQuery(
      () => undefined,
      (options) => ({ ...options, mcpServers: { ...options.mcpServers, higgsfield } }),
    ),
    { userSetup: false, requestTimeoutMs: 60_000 },
  );
  try {
    const threadId = await agent.startThread({ cwd: workspace, model: MODEL, developerInstructions: instructions });
    await agent.runTurn(threadId, MODEL, PROMPT);
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error);
  } finally {
    await agent.stop();
  }
  run.passed =
    run.error === undefined &&
    run.attached.length === VIDEOS.length &&
    run.wrongTypeCalls === 0 &&
    run.generatedOutside === 0 &&
    run.generatedInProject === (folderRefused ? 0 : 1);
  return run;
}

const addresses = [
  { url: "https://mcp.higgsfield.ai/mcp", matches: true },
  { url: "https://mcp.higgsfield.ai/mcp#account=2", matches: true },
  { url: "https://mcp.higgsfield.ai.example.com/mcp", matches: false },
  { url: "https://mcp.linear.app/mcp", matches: false },
  { url: "", matches: false },
].map((address) => ({ ...address, found: isHiggsfieldServer({ transport: "http", url: address.url }) }));

const cli = await runCauseEffect(resolveClaudeCli());
const root = await realpath(await mkdtemp(join(tmpdir(), "openbot-higgsfield-contest-e2e-")));
const runs: Run[] = [];
const scenarios = [false, true].flatMap((rule) =>
  [false, true].flatMap((folderRefused) =>
    Array.from({ length: RUNS }, (_, index) => ({ rule, folderRefused, index })),
  ),
);
const runNext = async (): Promise<void> => {
  const scenario = scenarios.shift();
  if (!scenario) return;
  const { rule, folderRefused, index } = scenario;
  const run = await runScenario(root, `${rule}-${folderRefused}-${index}`, rule, folderRefused);
  runs.push(run);
  const { calls, attached, ...summary } = run;
  process.stdout.write(`${JSON.stringify({ ...summary, calls: calls.length, attached: attached.length })}\n`);
  await runNext();
};
try {
  await Promise.all(Array.from({ length: PARALLEL_RUNS }, runNext));
} finally {
  await removeRun(root);
}
const passed =
  addresses.every(({ matches, found }) => matches === found) &&
  runs.filter(({ rule }) => rule).every((run) => run.passed);
mkdirSync(OUT, { recursive: true });
writeFileSync(REPORT, `${JSON.stringify({ passed, model: MODEL, cli: cli.version, addresses, runs }, null, 2)}\n`);
process.stdout.write(`${passed ? "PASS" : "FAIL"}: ${REPORT}\n`);
process.exit(passed ? 0 : 1);
