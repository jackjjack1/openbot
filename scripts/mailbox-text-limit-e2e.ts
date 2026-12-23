import { constants } from "node:buffer";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { MailboxProjectionState } from "../src/backend/database/mailbox-projection";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const NAME = "mailbox-text-limit-e2e";
const ROOT = process.env.OPENBOT_E2E_ROOT ?? resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build", NAME);
const MESSAGES = 140_000;
const TEXT_CHARS = 4_000;
const CHANNEL = "channel-1";
const AGENTS = 20;
const BASE = Date.parse("2026-10-01T00:00:00.000Z");

interface Report {
  electron: string | undefined;
  textLimit: number;
  storedChars: number;
  seconds: Record<string, number>;
  checks: Record<string, boolean>;
  passed: boolean;
  error: string | null;
}

const time = (offset: number) => new Date(BASE + offset * 1_000).toISOString();

function seedState(): MailboxProjectionState {
  const messages: MailboxProjectionState["messages"] = [];
  const deliveries: MailboxProjectionState["deliveries"] = [];
  for (let index = 0; index < MESSAGES; index++) {
    const inChannel = index === 1;
    messages.push({
      id: `message-${index}`,
      sender: { kind: "user" },
      text: `${index} `.padEnd(TEXT_CHARS, "x"),
      createdAt: time(index),
      attachments: [],
      replyToMessageId: null,
      ...(inChannel ? { channelId: CHANNEL } : {}),
    });
    if (inChannel) continue;
    deliveries.push({
      id: `delivery-${index}`,
      messageId: `message-${index}`,
      recipientAgentId: `agent-${index % AGENTS}`,
      status: "completed",
      turnId: `turn-${index}`,
      error: null,
      createdAt: time(index),
      ...(index === MESSAGES - 1 ? {} : { queueOrder: index }),
    });
  }
  return {
    messages,
    deliveries,
    drafts: [],
    generatedAttachments: [],
    pausedAgentIds: [],
    idempotency: {},
    reactions: [],
  };
}

function storedText(database: OpenBotDatabase): { chars: number; messages: number } {
  const row = database.connection
    .prepare("SELECT SUM(LENGTH(message_json)) AS chars, COUNT(*) AS messages FROM projection_mailbox_messages")
    .get();
  return { chars: Number(row?.chars), messages: Number(row?.messages) };
}

function normalizedWrites(database: OpenBotDatabase): number {
  return Number(
    database.connection
      .prepare(
        "SELECT COUNT(*) AS count FROM orchestration_command_receipts WHERE command_id LIKE 'mailbox:mailbox.normalized:%'",
      )
      .get()?.count,
  );
}

function lastDelivery(database: OpenBotDatabase): string {
  const row = database.connection
    .prepare("SELECT delivery_json FROM projection_deliveries WHERE delivery_id = ?")
    .get(`delivery-${MESSAGES - 1}`);
  return String(row?.delivery_json);
}

async function run(): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), `openbot-${NAME}-`));
  const checks: Record<string, boolean> = {};
  const seconds: Record<string, number> = {};
  const report: Report = {
    electron: process.versions.electron,
    textLimit: constants.MAX_STRING_LENGTH,
    storedChars: 0,
    seconds,
    checks,
    passed: false,
    error: null,
  };
  const step = async <Value>(name: string, work: () => Value | Promise<Value>): Promise<Value> => {
    const started = performance.now();
    const value = await work();
    seconds[name] = Math.round((performance.now() - started) / 100) / 10;
    return value;
  };
  let database = new OpenBotDatabase(join(root, "state"));
  const openStore = async () => {
    const mailbox = new MailboxStore(join(root, "state"), join(root, "shared"), database);
    await runCauseEffect(mailbox.initialize());
    return mailbox;
  };
  const reopen = async () => {
    database.close();
    database = new OpenBotDatabase(join(root, "state"));
    await runCauseEffect(database.initialize());
  };
  try {
    await runCauseEffect(database.initialize());
    await step("seed", () => database.replaceMailboxState("seed", seedState(), "mailbox.seeded"));
    const seeded = storedText(database);
    report.storedChars = seeded.chars;
    checks.historyIsAboveTheTextLimit = seeded.chars > constants.MAX_STRING_LENGTH;
    checks.oldRowHasNoQueueOrder = !lastDelivery(database).includes("queueOrder");

    await step("startThatRepairsAnOldRow", openStore);
    checks.repairIsSaved = lastDelivery(database).includes("queueOrder") && normalizedWrites(database) === 1;
    checks.repairKeepsEachMessage = storedText(database).chars === seeded.chars;

    await reopen();
    const mailbox = await step("startWithNothingToRepair", openStore);
    checks.unchangedStartWritesNothing = normalizedWrites(database) === 1;

    await step("deleteOneChannel", () => runCauseEffect(mailbox.deleteChannelData(CHANNEL)));
    checks.deleteRemovesOnlyTheChannel = storedText(database).messages === MESSAGES - 1;

    const receipt = await step("send", () =>
      runCauseEffect(
        mailbox.enqueue({ sender: { kind: "user" }, recipientAgentIds: ["agent-1"], text: "After the limit" }),
      ),
    );
    await reopen();
    const restarted = await step("startAfterASend", openStore);
    checks.newMessageStays = restarted.queuedDeliveryIds("agent-1").includes(receipt.deliveries[0]?.id ?? "");
    checks.noMessageIsLost = storedText(database).messages === MESSAGES;
    report.passed = Object.values(checks).every(Boolean);
  } catch (error) {
    report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  } finally {
    database.close();
    await rm(root, { recursive: true, force: true });
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}

async function runInElectron(): Promise<void> {
  const built = await Bun.build({
    entrypoints: [import.meta.path],
    outdir: join(OUT, "bundle"),
    target: "node",
    format: "esm",
    naming: "[name].mjs",
  });
  if (!built.success) throw new Error(built.logs.map(String).join("\n"));
  const electronRoot = join(ROOT, "node_modules", "electron");
  const electron = join(electronRoot, "dist", readFileSync(join(electronRoot, "path.txt"), "utf8").trim());
  const result = spawnSync(electron, [join(OUT, "bundle", `${NAME}.mjs`)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", OPENBOT_E2E_ROOT: ROOT },
    stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
}

if (process.versions.electron) await run();
else await runInElectron();
