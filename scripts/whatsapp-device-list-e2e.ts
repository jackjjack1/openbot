import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger } from "@openbot/logging";
import { newStoreKey, WhatsAppAuthStore } from "@openbot/whatsapp/auth-store";
import {
  type BinaryNode,
  Curve,
  generateSignalPubKey,
  makeWASocket,
  type SocketConfig,
} from "@openbot/whatsapp/baileys";
import { makeOpenBotSignalRepository } from "@openbot/whatsapp/signal-repository";
import { Effect } from "effect";
import { WebSocketServer } from "ws";
import { WhatsAppNoDeviceList, WhatsAppPostNeedsConfirmation } from "../src/backend/messaging/messaging-types";
import { WhatsAppSession } from "../src/backend/messaging/whatsapp/whatsapp-session";

const OUT = resolve(import.meta.dirname, "../.openbot-build/whatsapp-device-list-e2e");
const logger = createOpenBotLogger("whatsapp-device-list-e2e");
const QUERY_LIMIT_MS = 1_500;
const OWN = "48600100200";
const OWN_LID = "777001";
const CONTACT = "48600100300";
const CONTACT_LID = "999123";
const GROUP = "120363000000000001@g.us";
const OWN_PHONE = `${OWN_LID}@lid`;
const CONTACT_PHONE = `${CONTACT_LID}@lid`;

type Answer = "full" | "none" | "without-contact";

interface Case {
  name: string;
  to: string;
  answer: Answer;
  known?: "contact" | "own";
  sent: boolean;
  copies: string[];
}

const cases: Case[] = [
  {
    name: "WhatsApp gives the full list",
    to: `${CONTACT}@s.whatsapp.net`,
    answer: "full",
    sent: true,
    copies: [CONTACT_PHONE, OWN_PHONE],
  },
  { name: "Message yourself, full list", to: `${OWN}@s.whatsapp.net`, answer: "full", sent: true, copies: [] },
  { name: "group, full list", to: GROUP, answer: "full", sent: true, copies: [CONTACT_PHONE, OWN_PHONE] },
  { name: "no answer for any device", to: `${CONTACT}@s.whatsapp.net`, answer: "none", sent: false, copies: [] },
  {
    name: "contact known, no answer for the own phone",
    to: `${CONTACT}@s.whatsapp.net`,
    answer: "none",
    known: "contact",
    sent: false,
    copies: [],
  },
  {
    name: "own phone known, no answer for the contact",
    to: `${CONTACT}@s.whatsapp.net`,
    answer: "none",
    known: "own",
    sent: false,
    copies: [],
  },
  {
    name: "the answer has no device of the contact",
    to: `${CONTACT}@s.whatsapp.net`,
    answer: "without-contact",
    sent: false,
    copies: [],
  },
  { name: "Message yourself, no answer", to: `${OWN}@s.whatsapp.net`, answer: "none", sent: false, copies: [] },
  { name: "group, no answer", to: GROUP, answer: "none", sent: false, copies: [] },
];

function bigEndian(value: number, size: number): Uint8Array {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes.subarray(4 - size);
}

function node(tag: string, content: BinaryNode["content"], attrs: BinaryNode["attrs"] = {}): BinaryNode {
  return { tag, attrs, ...(content === undefined ? {} : { content }) };
}

function keysOf(jid: string): BinaryNode {
  const identity = Curve.generateKeyPair();
  const signed = Curve.generateKeyPair();
  const once = Curve.generateKeyPair();
  return node(
    "user",
    [
      node("registration", bigEndian(7, 4)),
      node("identity", identity.public),
      node("skey", [
        node("id", bigEndian(1, 3)),
        node("value", signed.public),
        node("signature", Curve.sign(identity.private, generateSignalPubKey(signed.public))),
      ]),
      node("key", [node("id", bigEndian(2, 3)), node("value", once.public)]),
    ],
    { jid },
  );
}

function isOwn(jid: string): boolean {
  return jid.startsWith(OWN) || jid.startsWith(OWN_LID);
}

function devicesOf(jid: string): BinaryNode {
  const devices = (isOwn(jid) ? [0, 5] : [0]).map((id) =>
    node("device", undefined, { id: String(id), ...(id ? { "key-index": "1" } : {}) }),
  );
  return node(
    "user",
    [
      node("devices", [node("device-list", devices)]),
      ...(jid.endsWith("@lid") ? [] : [node("lid", undefined, { val: `${isOwn(jid) ? OWN_LID : CONTACT_LID}@lid` })]),
    ],
    { jid },
  );
}

const groupInfo = node(
  "group",
  [node("participant", undefined, { jid: OWN_PHONE }), node("participant", undefined, { jid: CONTACT_PHONE })],
  { id: "120363000000000001", subject: "Team", creation: "1", s_t: "1", addressing_mode: "lid" },
);

async function run(entry: Case) {
  const root = await mkdtemp(join(tmpdir(), "openbot-whatsapp-devices-"));
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((done) => server.once("listening", done));
  const address = server.address();
  assert.ok(typeof address === "object" && address, "The local server has no port.");
  const store = WhatsAppAuthStore.open({ path: join(root, "store.db"), key: newStoreKey() });
  store.creds.me = { id: `${OWN}:5@s.whatsapp.net`, lid: `${OWN_LID}:5@lid`, name: "Ana" };
  const blank = new Uint8Array(32);
  store.creds.account = {
    details: blank,
    accountSignatureKey: blank,
    accountSignature: blank,
    deviceSignature: blank,
  };
  store.saveCreds();
  let answer: Answer = "full";
  let stanzas: string[][] = [];
  let socket: ReturnType<typeof makeWASocket> | undefined;
  const reply = (event: string, message: BinaryNode) => void setTimeout(() => socket?.ws.emit(event, message), 5);
  const serve = (xml: string) => {
    const id = /^<\w+[^>]*? id='([^']+)'/u.exec(xml)?.[1] ?? "";
    if (xml.startsWith("<message")) {
      stanzas.push([...xml.matchAll(/<to jid='([^']+)'/gu)].map((match) => match[1] ?? ""));
      reply("CB:ack,class:message", node("ack", undefined, { id, class: "message" }));
      return;
    }
    if (!xml.startsWith("<iq")) return;
    const jids = [...xml.matchAll(/<user jid='([^']+)'/gu)].map((match) => match[1] ?? "");
    const respond = (content: BinaryNode[]) => reply(`TAG:${id}`, node("iq", content, { id, type: "result" }));
    if (xml.includes("xmlns='usync'")) {
      const asksDevices = xml.includes("<devices");
      if (asksDevices && answer === "none") return;
      const users = asksDevices && answer === "without-contact" ? jids.filter(isOwn) : jids;
      respond([node("usync", [node("list", users.map(devicesOf))])]);
    } else if (xml.includes("xmlns='encrypt'") && jids.length) respond([node("list", jids.map(keysOf))]);
    else if (xml.includes("xmlns='w:g2'")) respond([groupInfo]);
    else respond([]);
  };
  const wire: SocketConfig["logger"] = {
    level: "trace",
    child: () => wire,
    trace: (event) => {
      if (isDynamicRecord(event) && typeof event.xml === "string") serve(event.xml);
    },
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const session = new WhatsAppSession({
    store,
    fetchVersion: async () => null,
    makeSignalRepository: makeOpenBotSignalRepository,
    createSocket: (config) => {
      const opened = makeWASocket({
        ...config,
        logger: wire,
        fireInitQueries: false,
        defaultQueryTimeoutMs: QUERY_LIMIT_MS,
        waWebSocketUrl: `ws://127.0.0.1:${address.port}`,
      });
      socket = opened;
      opened.ws.on("open", () => opened.ev.emit("connection.update", { connection: "open" }));
      return opened;
    },
  });
  const send = (text: string) =>
    Effect.runPromise(
      Effect.result(session.send(entry.to, { text }).pipe(Effect.provideService(WhatsAppPostNeedsConfirmation, true))),
    );
  try {
    session.start();
    if (entry.known) {
      assert.equal((await send("first"))._tag, "Success", "The first message was not sent.");
      const changed = entry.known === "own" ? CONTACT_PHONE : OWN_PHONE;
      socket?.ws.emit(
        "CB:notification",
        node("notification", [node("update", [node("device", undefined, { jid: changed })])], {
          id: "CHANGED",
          from: changed,
          type: "devices",
          t: "1",
        }),
      );
      await new Promise((done) => setTimeout(done, 200));
    }
    answer = entry.answer;
    stanzas = [];
    const result = await send("Hello");
    const sent = result._tag === "Success";
    const noDeviceList = result._tag === "Failure" && result.failure.cause instanceof WhatsAppNoDeviceList;
    const stanzaCount = stanzas.length;
    assert.equal(sent, entry.sent, `${entry.name}: the message ${sent ? "counts as sent" : "was not sent"}.`);
    assert.equal(noDeviceList, !entry.sent, `${entry.name}: the failure has another reason.`);
    assert.equal(stanzaCount, entry.sent ? 1 : 0, `${entry.name}: ${stanzaCount} messages left.`);
    for (const copy of entry.copies)
      assert.ok(
        stanzas[0]?.includes(copy),
        `${entry.name}: ${copy === OWN_PHONE ? "the own phone" : "the contact"} got no copy.`,
      );
    if (!entry.sent) {
      answer = "full";
      assert.equal((await send("Hello again"))._tag, "Success", `${entry.name}: the next message was not sent.`);
      assert.ok((stanzas[0]?.length ?? 0) > 0, `${entry.name}: the next message has no copies.`);
    }
    return { name: entry.name, passed: true, sent, messages: stanzaCount };
  } finally {
    await Effect.runPromise(session.stop());
    store.close();
    for (const client of server.clients) client.terminate();
    server.close();
    await rm(root, { recursive: true, force: true });
  }
}

const results = await Promise.all(
  cases.map((entry) =>
    run(entry).catch((error: unknown) => ({
      name: entry.name,
      passed: false,
      error: error instanceof Error ? error.message : String(error),
    })),
  ),
);
const passed = results.every((result) => result.passed);
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "report.json"), `${JSON.stringify({ passed, results }, null, 2)}\n`);
for (const result of results) logger.info(JSON.stringify(result));
logger.info(`${passed ? "PASSED" : "FAILED"}: ${results.filter((result) => result.passed).length}/${results.length}`);
process.exit(passed ? 0 : 1);
