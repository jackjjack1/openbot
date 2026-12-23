import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isProgressBubbleItemId } from "@openbot/contracts/conversation-narration";
import { openBotOpeningPersonality } from "../src/backend/agent/openbot-personality";
import { resolveClaudeCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { type AppServerNotification, getRecord, getString } from "../src/backend/protocol";
import { observedQuery, removeRun, startClaudeAgent } from "./claude-agent-harness";

const OUT = resolve(import.meta.dirname, "../.openbot-build/claude-progress-bubbles-smoke");
const argument = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(`--${name}=`.length);
const MODELS = (argument("models") ?? "claude-opus-5-6,claude-sonnet-5-6").split(",");
const SUMMARIES_MODEL = argument("summaries-model") ?? "claude-opus-5-6";
const PROMPT = [
  "The totals in report.txt are wrong. Find out why and fix it so that `node build.js` writes the right totals.",
  "Open one file at a time and keep me posted while you work.",
].join(" ");

const FILES: Record<string, string> = {
  "build.js":
    'const fs = require("node:fs");\nconst { load } = require("./load.js");\nconst { total } = require("./total.js");\nconst rows = load("sales.csv");\nfs.writeFileSync("report.txt", Object.entries(total(rows)).map(([k, v]) => `${k}: ${v}`).join("\\n") + "\\n");\n',
  "load.js":
    'const fs = require("node:fs");\nconst { number } = require("./number.js");\nexports.load = (file) => fs.readFileSync(file, "utf8").trim().split("\\n").slice(1).map((line) => {\n  const [region, amount, kind] = line.split(";");\n  return { region: region.trim(), amount: number(amount), kind };\n});\n',
  "number.js": 'exports.number = (text) => Number.parseFloat(text.replace(",", ""));\n',
  "total.js":
    "exports.total = (rows) => {\n  const sums = {};\n  for (const row of rows) sums[row.region] = (sums[row.region] ?? 0) + row.amount;\n  return sums;\n};\n",
  "sales.csv":
    "region;amount;kind\nNorth;1.200,50;sale\nNorth;100,00;refund\nSouth;80,25;sale\nsouth;19,75;sale\nEast;2.000,00;sale\nEast;500,00;refund\n",
  "README.md":
    "Amounts use the Polish format: a dot groups thousands and a comma starts the decimals. A refund lowers the total. Region names ignore case.\n",
  "report.txt": "North: 11.2\nSouth: 8025\nsouth: 1975\nEast: 52\n",
};

interface Block {
  type: string;
  text: string;
}

interface Step {
  blocks: Block[];
  outputTokens: number | null;
  thinkingTokens: number | null;
}

interface VariantReport {
  model: string;
  summaries: boolean;
  steps: Step[];
  updates: number;
  bubbles: string[];
  thinkingGroup: string;
  otherNotes: { id: string; text: string }[];
  answer: string;
  seconds: number;
  error?: string;
}

const root = await realpath(await mkdtemp(join(tmpdir(), "openbot-claude-progress-bubbles-")));
const cli = await runCauseEffect(resolveClaudeCli());

async function run(model: string, summaries: boolean): Promise<VariantReport> {
  const workspace = join(root, `${model}-${summaries ? "on" : "off"}`);
  mkdirSync(workspace, { recursive: true });
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(workspace, name), text);
  if (summaries) {
    mkdirSync(join(workspace, ".claude"));
    writeFileSync(join(workspace, ".claude", "settings.json"), JSON.stringify({ showThinkingSummaries: true }));
  }
  const report: VariantReport = {
    model,
    summaries,
    steps: [],
    updates: 0,
    bubbles: [],
    thinkingGroup: "",
    otherNotes: [],
    answer: "",
    seconds: 0,
  };
  const createQuery = observedQuery((message) => {
    if (message.type === "result" && message.subtype === "success") report.answer = message.result;
    if (message.type !== "stream_event" || message.parent_tool_use_id !== null) return;
    const event = message.event;
    if (event.type === "message_start") {
      report.steps.push({ blocks: [], outputTokens: null, thinkingTokens: null });
      return;
    }
    const step = report.steps.at(-1);
    if (!step) return;
    if (event.type === "content_block_start") {
      const name = "name" in event.content_block ? `:${event.content_block.name}` : "";
      step.blocks.push({ type: `${event.content_block.type}${name}`, text: "" });
    }
    const block = step.blocks.at(-1);
    if (event.type === "content_block_delta" && block) {
      if (event.delta.type === "text_delta") block.text += event.delta.text;
      if (event.delta.type === "thinking_delta") block.text += event.delta.thinking;
    }
    if (event.type === "message_delta") {
      const details = getRecord(event.usage, "output_tokens_details");
      step.outputTokens = event.usage.output_tokens;
      step.thinkingTokens = typeof details?.thinking_tokens === "number" ? details.thinking_tokens : null;
    }
  });
  const agent = startClaudeAgent(cli, createQuery, { userSetup: false, requestTimeoutMs: 180_000 });
  agent.client.on("notification", (notification: AppServerNotification) => {
    const item = getRecord(notification.params, "item");
    if (notification.method !== "item/completed" || getString(item, "phase") !== "commentary") return;
    const id = getString(item, "id") ?? "";
    const text = getString(item, "text") ?? "";
    if (isProgressBubbleItemId(id, "claude")) report.bubbles.push(text);
    else if (id.endsWith(":reasoning")) report.thinkingGroup = text;
    else report.otherNotes.push({ id: id.replace(/^[^:]+/u, "turn"), text });
  });
  const startedAt = Date.now();
  try {
    const threadId = await agent.startThread({
      cwd: workspace,
      model,
      developerInstructions: openBotOpeningPersonality("natural", "Ada", "Assistant"),
    });
    await agent.runTurn(threadId, model, PROMPT);
  } catch (caught) {
    report.error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    report.seconds = Math.round((Date.now() - startedAt) / 1000);
    await agent.stop();
  }
  return report;
}

const endsStep = (block: Block | undefined) => /^(?:server_|mcp_)?tool_use/u.test(block?.type ?? "");

function check(report: VariantReport): string[] {
  const failures: string[] = report.error ? [report.error] : [];
  const updates = report.steps.flatMap(({ blocks }) =>
    blocks.filter((block, index) => block.type === "thinking" && block.text.trim() && endsStep(blocks[index + 1])),
  );
  for (const { text } of updates) {
    const shown = report.bubbles.filter((bubble) => bubble === text.trim()).length;
    const expected = report.summaries ? 0 : 1;
    if (shown !== expected) failures.push(`${shown} bubbles, not ${expected}, for the update ${JSON.stringify(text)}.`);
    if (!report.summaries && report.thinkingGroup.includes(text.trim()))
      failures.push(`the thinking group also shows the update ${JSON.stringify(text)}.`);
  }
  report.updates = updates.length;
  return failures.map((failure) => `${report.model} summaries=${report.summaries}: ${failure}`);
}

const reports = await Promise.all([...MODELS.map((model) => run(model, false)), run(SUMMARIES_MODEL, true)]);
await removeRun(root);
const failures = reports.flatMap(check);
if (!reports.some((report) => !report.summaries && report.updates > 0))
  failures.push("No model sent an update in a thinking block, so this run proves nothing.");
mkdirSync(OUT, { recursive: true });
writeFileSync(
  join(OUT, `${argument("report") ?? "report"}.json`),
  `${JSON.stringify({ cli: cli.version, passed: failures.length === 0, failures, reports }, null, 2)}\n`,
);
for (const report of reports) {
  process.stdout.write(
    `\n${report.model} summaries=${report.summaries} ${report.seconds}s updates=${report.updates} bubbles=${report.bubbles.length} group=${report.thinkingGroup.length} other=${report.otherNotes.length} ${report.error ?? ""}\n`,
  );
  for (const step of report.steps)
    process.stdout.write(
      `  [out ${step.outputTokens} think ${step.thinkingTokens}] ${step.blocks.map((block) => `${block.type}${block.type.startsWith("t") && !block.type.startsWith("tool") ? `(${block.text.length} ${JSON.stringify(block.text.slice(0, 110))})` : ""}`).join(" | ")}\n`,
    );
}
process.stdout.write(failures.length > 0 ? `\nFAILED\n${failures.join("\n")}\n` : "\nPASSED\n");
if (failures.length > 0) process.exitCode = 1;
