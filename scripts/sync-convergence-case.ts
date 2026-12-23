import assert from "node:assert/strict";
import {
  decodeSyncClientMessage,
  decodeSyncServerMessage,
  type SyncLogRow,
} from "@openbot/contracts/team-protocol/sync-v1";
import { createSyncClient, SyncLogAbortError } from "@openbot/team-client/sync-client";
import { SYNC_SLOW_CLIENT_BYTES, SyncHub } from "../src/main/team-api/sync-hub";

interface Row {
  readonly id: string;
  readonly step: number;
}

interface Meta {
  readonly step: number;
}

type Random = (limit: number) => number;

const STEPS = 60;
const ROW_KEYS = 6;
const LOG_LIMIT = 5;
const READ_SEED_OFFSET = 1_000_000_000;
const LOG_NAME = "messages";
const LOG_PARAM = "thread-1";

function seededRandom(seed: number): Random {
  let state = seed;
  return (limit) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
  };
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function waitTasks(count: number): Promise<void> {
  for (let task = 0; task < count; task += 1) await nextTask();
}

function decodeRow(value: unknown): Row {
  assert.ok(typeof value === "object" && value !== null && "id" in value && "step" in value);
  assert.ok(typeof value.id === "string" && typeof value.step === "number");
  return { id: value.id, step: value.step };
}

function decodeMeta(value: unknown): Meta {
  assert.ok(typeof value === "object" && value !== null && "step" in value && typeof value.step === "number");
  return { step: value.step };
}

function byId(rows: Iterable<Row>): Row[] {
  return [...rows].sort((left, right) => left.id.localeCompare(right.id));
}

function createHost(random: Random, readRandom: Random, onError: (error: unknown) => void) {
  const keyed = new Map<string, Row>();
  const whole = new Map<string, Row>();
  const messages = new Map<string, Row>();
  const changes: { sequence: number; key: string }[] = [];
  let sequence = 0;
  let oldestSequence = 0;
  let metaStep = 0;
  let created = 0;

  const orderOf = (key: string) => key.slice(1).padStart(8, "0");
  const logRows = (): SyncLogRow[] =>
    [...messages]
      .map(([key, value]) => ({ key, order: orderOf(key), value }))
      .sort((left, right) => left.order.localeCompare(right.order));
  const page = (rows: readonly SyncLogRow[], limit: number) => ({
    rows: rows.slice(-limit),
    olderCursor: rows.length > limit ? (rows.at(-limit)?.key ?? null) : null,
  });
  const slowRead = async <Value>(read: () => Value): Promise<Value> => {
    await waitTasks(readRandom(3));
    const value = read();
    await waitTasks(readRandom(4));
    return value;
  };
  const read = <Value>(value: () => Value): Value | Promise<Value> => (readRandom(2) ? value() : slowRead(value));

  const hub = new SyncHub<null, object>(
    {
      collections: [
        {
          name: "keyed",
          read: () => read(() => [...keyed]),
          readKeys: (_viewer, _param, keys) => read(() => [...keyed].filter(([key]) => keys.includes(key))),
        },
        { name: "whole", shared: true, read: () => read(() => [...whole]) },
      ],
      logs: [
        {
          name: LOG_NAME,
          shared: true,
          sharedMeta: true,
          latest: (_viewer, _param, limit) => read(() => ({ ...page(logRows(), limit), cursor: String(sequence) })),
          since: (_viewer, _param, cursor) =>
            read(() => {
              if (Number(cursor) < oldestSequence) return "reset";
              const changed = new Set(
                changes.filter((change) => change.sequence > Number(cursor)).map(({ key }) => key),
              );
              return {
                rows: logRows().filter(({ key }) => changed.has(key)),
                deletes: [...changed].filter((key) => !messages.has(key)),
                cursor: String(sequence),
              };
            }),
          older: (_viewer, _param, before, limit) =>
            read(() =>
              page(
                logRows().filter(({ order }) => order < orderOf(before)),
                limit,
              ),
            ),
          meta: () => read(() => ({ step: metaStep })),
        },
      ],
    },
    onError,
  );

  const writeRow = (rows: Map<string, Row>, step: number): string => {
    const id = `k${random(ROW_KEYS)}`;
    if (random(4)) rows.set(id, { id, step });
    else rows.delete(id);
    return id;
  };
  const recordMessage = (key: string) => {
    sequence += 1;
    changes.push({ sequence, key });
  };
  const writeMessage = (step: number) => {
    const existing = random(5) < 2 ? [...messages.keys()][random(Math.max(1, messages.size))] : undefined;
    created += existing ? 0 : 1;
    const key = existing ?? `m${created}`;
    if (existing && random(5) < 2) messages.delete(key);
    else messages.set(key, { id: key, step });
    recordMessage(key);
    metaStep = step;
    hub.changedLog(`${LOG_NAME}:${LOG_PARAM}`);
  };
  const deleteNewestMessages = (step: number) => {
    for (const { key } of logRows().slice(-LOG_LIMIT - random(LOG_LIMIT))) {
      messages.delete(key);
      recordMessage(key);
    }
    metaStep = step;
    hub.changedLog(`${LOG_NAME}:${LOG_PARAM}`);
  };
  return {
    hub,
    keyed,
    whole,
    messages: () => logRows().map(({ value }) => decodeRow(value)),
    metaStep: () => metaStep,
    writeKeyed: (step: number) => hub.changed("keyed", [writeRow(keyed, step)]),
    writeWhole: (step: number) => {
      writeRow(whole, step);
      hub.changed("whole");
    },
    writeMessage,
    deleteNewestMessages,
    forgetChanges: () => {
      oldestSequence = sequence;
    },
  };
}

type Host = ReturnType<typeof createHost>;

function createPeer(host: Host, viewerKey: string, onError: (error: unknown) => void) {
  let connection: object | null = null;
  let buffered = 0;
  const client = createSyncClient({
    onError,
    async send(message) {
      const sender = connection;
      if (!sender) throw new Error("The peer is offline.");
      const text = JSON.stringify(message);
      await nextTask();
      const decoded = decodeSyncClientMessage(JSON.parse(text));
      assert.ok(decoded, `The host refused ${text}`);
      if (connection === sender) host.hub.receive(sender, decoded);
    },
  });
  const spec = (name: string) => ({ name, key: (row: Row) => row.id, decode: decodeRow });
  const keyed = client.collection(spec("keyed"));
  const whole = client.collection(spec("whole"));
  const log = client.log(spec(LOG_NAME), LOG_PARAM, { limit: LOG_LIMIT, decodeMeta });
  const disconnect = () => {
    if (!connection) return;
    host.hub.close(connection);
    connection = null;
    client.pause();
  };
  const connect = () => {
    if (connection) return;
    const opened = {};
    connection = opened;
    buffered = 0;
    host.hub.open(opened, {
      send: (_message, text) => {
        setImmediate(() => {
          const decoded = decodeSyncServerMessage(JSON.parse(text));
          if (!decoded) onError(new Error(`The client refused ${text}`));
          else if (connection === opened) client.receive(decoded);
        });
      },
      viewer: () => ({ key: viewerKey, sharedKey: "shared", value: null }),
      bufferedAmount: () => buffered,
      close: disconnect,
    });
    client.resubscribe();
  };
  return {
    client,
    connect,
    disconnect,
    toggle: () => (connection ? disconnect() : connect()),
    loadOlder: () => {
      if (!log.hasOlder()) return;
      log.loadOlder(LOG_LIMIT).catch((error: unknown) => {
        if (!(error instanceof SyncLogAbortError)) onError(error);
      });
    },
    setSlow: (slow: boolean) => {
      buffered = slow ? SYNC_SLOW_CLIENT_BYTES : 0;
    },
    hasEmptyWindow: () => log.hasOlder() && log.rows().length === 0,
    assertCurrent(label: string) {
      assert.deepEqual([keyed.status(), whole.status(), log.status()], ["synced", "synced", "synced"], label);
      assert.deepEqual(byId(keyed.values()), byId(host.keyed.values()), `${label}: keyed collection`);
      assert.deepEqual(byId(whole.values()), byId(host.whole.values()), `${label}: whole collection`);
      const rows = log.rows().map(({ entity }) => entity);
      const messages = host.messages();
      const first = log.hasOlder() ? messages.findIndex(({ id }) => id === rows[0]?.id) : 0;
      assert.deepEqual(rows, messages.slice(first), `${label}: message log`);
      assert.deepEqual(log.meta(), { step: host.metaStep() }, `${label}: page meta`);
    },
  };
}

async function runSequence(seed: number): Promise<number> {
  const random = seededRandom(seed);
  const errors: unknown[] = [];
  const onError = (error: unknown) => errors.push(error);
  const host = createHost(random, seededRandom(seed + READ_SEED_OFFSET), onError);
  const peers = Array.from({ length: 1 + random(4) }, (_, index) =>
    createPeer(host, random(3) ? "member-a" : `member-${index}`, onError),
  );
  const anyPeer = () => peers[random(peers.length)];
  for (const peer of peers) peer.connect();
  const actions: readonly ((step: number) => void)[] = [
    host.writeKeyed,
    host.writeKeyed,
    host.writeKeyed,
    host.writeWhole,
    host.writeWhole,
    host.writeMessage,
    host.writeMessage,
    host.writeMessage,
    host.writeMessage,
    host.writeMessage,
    host.writeMessage,
    host.deleteNewestMessages,
    () => anyPeer()?.toggle(),
    () => anyPeer()?.setSlow(random(2) === 1),
    () => anyPeer()?.loadOlder(),
    () => (random(2) ? host.forgetChanges() : host.hub.changedAll()),
  ];
  for (let step = 1; step <= STEPS; step += 1) {
    actions[random(actions.length)]?.(step);
    if (random(3) === 0) host.hub.flush();
    await waitTasks(random(3));
  }
  for (const peer of peers) {
    peer.setSlow(false);
    peer.connect();
  }
  await waitTasks(3);
  for (const [index, peer] of peers.entries()) {
    const label = `seed ${seed}, client ${index}`;
    assert.equal(await peer.client.barrier(), true, `${label}: barrier`);
    if (peer.hasEmptyWindow()) assert.equal(await peer.client.barrier(), true, `${label}: new window`);
    peer.assertCurrent(label);
  }
  assert.deepEqual(errors, [], `seed ${seed}`);
  for (const peer of peers) {
    peer.disconnect();
    peer.client.dispose();
  }
  return peers.length;
}

export async function syncConvergenceCase(sequences: number) {
  let clients = 0;
  for (let seed = 1; seed <= sequences; seed += 1) clients += await runSequence(seed);
  return { sequences, clients, stepsPerSequence: STEPS };
}
