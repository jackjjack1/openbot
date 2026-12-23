import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { HostConnectionError } from "../apps/browser-extension/src/host-connection-error";
import { createReconnectLoop, type ReconnectTimers } from "../apps/browser-extension/src/reconnect-loop";
import { askPanels, onlineHostAfter, panelReply } from "../apps/browser-extension/src/x-panel-route";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build", "browser-extension-reconnect-backoff-e2e");
const FULL_JITTER = 0.99999;

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown) {
  checks.push({ name, passed, ...(detail === undefined ? {} : { detail }) });
}

function createHarness(random: () => number) {
  const scheduled: { run: () => void; delayMs: number; cancelled: boolean }[] = [];
  const timers: ReconnectTimers = (run, delayMs) => {
    const entry = { run, delayMs, cancelled: false };
    scheduled.push(entry);
    return () => {
      entry.cancelled = true;
    };
  };
  let outcome: "offline" | "server_off" | "unavailable" | "identity_changed" | "update_required" | "online" = "offline";
  let gate: Promise<void> | null = null;
  const attempts: string[] = [];
  const failures: unknown[] = [];
  const loop = createReconnectLoop({
    async connectAgain(hostId, connected) {
      attempts.push(hostId);
      if (gate) await gate;
      if (outcome === "offline") throw new Error("offline");
      if (outcome !== "online") throw new HostConnectionError(outcome, outcome);
      connected();
    },
    fail: (_hostId, error) => failures.push(error),
    timers,
    random,
  });
  const pending = () => scheduled.filter((entry) => !entry.cancelled);
  const fireNext = async () => {
    const entry = pending().at(-1);
    if (!entry) return null;
    entry.cancelled = true;
    entry.run();
    await settle();
    return entry.delayMs;
  };
  return {
    loop,
    attempts,
    failures,
    pending,
    fireNext,
    lastDelay: () => pending().at(-1)?.delayMs ?? null,
    setOutcome: (next: typeof outcome) => {
      outcome = next;
    },
    hold() {
      let open: () => void = () => {};
      gate = new Promise<void>((done) => {
        open = done;
      });
      return async () => {
        gate = null;
        open();
        await settle();
      };
    },
  };
}

const CONNECT_MS = 400;
const HOUR_MS = 60 * 60_000;

function createSharedSession(clients: number) {
  let clock = 0;
  let owner: number | null = null;
  let connects = 0;
  let focused: number | null = null;
  let ownedSince = 0;
  const ownedMs = Array.from({ length: clients }, () => 0);
  let queue: { at: number; run: () => void }[] = [];
  const at = (delayMs: number, run: () => void) => {
    const entry = { at: clock + delayMs, run };
    queue.push(entry);
    return () => {
      queue = queue.filter((queued) => queued !== entry);
    };
  };
  const loops = Array.from({ length: clients }, (_, client) =>
    createReconnectLoop({
      connectAgain: (_hostId, connected) =>
        new Promise<void>((done) => {
          connects += 1;
          at(CONNECT_MS, () => {
            takeSession(client);
            connected();
            done();
          });
        }),
      fail: () => undefined,
      timers: (run, delayMs) => at(delayMs, run),
      random: () => 0,
      now: () => clock,
      foreground: () => focused === client,
    }),
  );
  function takeSession(client: number) {
    const previous = owner;
    settleOwner();
    owner = client;
    loops[client]?.online();
    if (previous !== null && previous !== client) loops[previous]?.offline("host");
  }
  function settleOwner() {
    if (owner !== null) ownedMs[owner] = (ownedMs[owner] ?? 0) + clock - ownedSince;
    ownedSince = clock;
  }
  return {
    loops,
    takeSession,
    focus(client: number | null) {
      focused = client;
    },
    drop(client: number) {
      settleOwner();
      owner = null;
      loops[client]?.offline("host");
    },
    ownedMs(client: number) {
      settleOwner();
      return ownedMs[client] ?? 0;
    },
    connects: () => connects,
    owner: () => owner,
    async run(durationMs: number) {
      const end = clock + durationMs;
      for (;;) {
        await settle();
        const next = queue.filter((entry) => entry.at <= end).sort((left, right) => left.at - right.at)[0];
        if (!next) break;
        queue = queue.filter((entry) => entry !== next);
        clock = next.at;
        next.run();
      }
      clock = end;
    },
  };
}

async function settle() {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
}

async function run() {
  const plain = createHarness(() => 0);
  await plain.loop.reconnect("host");
  await settle();
  const delays: (number | null)[] = [plain.lastDelay()];
  for (let step = 0; step < 10; step += 1) {
    await plain.fireNext();
    delays.push(plain.lastDelay());
  }
  check(
    "the wait doubles from 15 s to the 5 min cap after the fast tries",
    JSON.stringify(delays) ===
      JSON.stringify([500, 1_200, 2_700, 4_800, 15_000, 30_000, 60_000, 120_000, 240_000, 300_000, 300_000]),
    { delays },
  );
  check("each wait makes one reconnect try", plain.attempts.length === 11, { attempts: plain.attempts.length });

  const jittered = createHarness(() => FULL_JITTER);
  await jittered.loop.reconnect("host");
  await settle();
  for (let step = 0; step < 10; step += 1) await jittered.fireNext();
  const jitteredDelay = jittered.lastDelay() ?? 0;
  check("the jitter adds at most 20 percent to the capped wait", jitteredDelay > 300_000 && jitteredDelay <= 360_000, {
    delay: jitteredDelay,
  });

  jittered.setOutcome("online");
  await jittered.fireNext();
  jittered.setOutcome("offline");
  await jittered.loop.reconnect("host");
  await settle();
  check("a successful connect resets the wait", jittered.lastDelay() === 500, { delay: jittered.lastDelay() });

  const network = createHarness(() => 0);
  await network.loop.reconnect("host");
  await settle();
  for (let step = 0; step < 6; step += 1) await network.fireNext();
  const beforeOnline = network.attempts.length;
  network.loop.networkRestored("host");
  await settle();
  check("a network online event tries again at once", network.attempts.length === beforeOnline + 1, {
    before: beforeOnline,
    after: network.attempts.length,
  });
  check("a network online event resets the wait", network.lastDelay() === 500, { delay: network.lastDelay() });
  check("only one wait is pending after the online event", network.pending().length === 1, {
    pending: network.pending().length,
  });

  const user = createHarness(() => 0);
  await user.loop.reconnect("host");
  await settle();
  for (let step = 0; step < 6; step += 1) await user.fireNext();
  user.loop.stop();
  check("a user reconnect cancels the pending wait", user.pending().length === 0, { pending: user.pending().length });
  await user.loop.reconnect("host");
  await settle();
  check("a user reconnect resets the wait", user.lastDelay() === 500, { delay: user.lastDelay() });

  const flight = createHarness(() => 0);
  const release = flight.hold();
  const inFlight = flight.loop.reconnect("host");
  flight.loop.stop();
  await release();
  await inFlight;
  check("a try that ends after a user reconnect schedules no wait", flight.pending().length === 0, {
    pending: flight.pending().length,
  });

  const off = createHarness(() => 0);
  off.loop.waitForServer("host");
  check("a later retry for a server that is off does not connect at once", off.attempts.length === 0, {
    attempts: off.attempts.length,
  });
  check("a server that is off skips the four fast tries", off.lastDelay() === 15_000, { delay: off.lastDelay() });
  off.setOutcome("server_off");
  await off.fireNext();
  check("another offline answer doubles the wait", off.lastDelay() === 30_000, { delay: off.lastDelay() });
  off.setOutcome("online");
  off.loop.networkRestored("host");
  await settle();
  check(
    "network recovery connects at once and cancels the wait for the server",
    off.attempts.length === 2 && off.pending().length === 0,
    {
      attempts: off.attempts.length,
      pending: off.pending().length,
    },
  );

  const interrupted = createHarness(() => 0);
  interrupted.setOutcome("unavailable");
  await interrupted.loop.reconnect("host");
  check("a temporary connection failure keeps the fast retry", interrupted.lastDelay() === 500);
  interrupted.setOutcome("server_off");
  await interrupted.fireNext();
  check("an offline answer during fast retries starts the cooldown", interrupted.lastDelay() === 15_000);
  interrupted.loop.stop();
  interrupted.setOutcome("online");
  await interrupted.loop.reconnect("host");
  check(
    "a manual retry connects without waiting for the server timer",
    interrupted.attempts.length === 3 && interrupted.pending().length === 0,
  );

  for (const problem of ["identity_changed", "update_required"] as const) {
    const fatal = createHarness(() => 0);
    fatal.setOutcome(problem);
    await fatal.loop.reconnect("host");
    check(`${problem} stops automatic retries`, fatal.failures.length === 1 && fatal.pending().length === 0);
  }

  const shared = createSharedSession(2);
  shared.takeSession(0);
  shared.takeSession(1);
  await shared.run(HOUR_MS);
  const firstHour = shared.connects();
  await shared.run(HOUR_MS);
  const secondHour = shared.connects() - firstHour;
  check("two windows with one session stop pushing each other off all the time", firstHour <= 60 && secondHour <= 30, {
    firstHour,
    secondHour,
  });
  const waiting = shared.owner() === 0 ? 1 : 0;
  await shared.run(60_000);
  const beforeThrottle = shared.connects();
  shared.focus(waiting);
  void shared.loops[waiting]?.retryNow("host", 24 * HOUR_MS);
  await shared.run(CONNECT_MS);
  check("a status check does not end a wait that is too new", shared.connects() === beforeThrottle);
  const beforeFocus = shared.connects();
  const ownedBefore = shared.ownedMs(waiting);
  void shared.loops[waiting]?.retryNow("host");
  await shared.run(CONNECT_MS);
  check("the window that the user opens connects at once", shared.owner() === waiting);
  await shared.run(10 * 60_000);
  const focusConnects = shared.connects() - beforeFocus;
  const focusShare = (shared.ownedMs(waiting) - ownedBefore) / (10 * 60_000);
  check("the focused window keeps the session", focusShare > 0.95 && focusConnects <= 30, {
    focusShare,
    focusConnects,
  });

  const polled = createSharedSession(3);
  for (const client of [0, 1, 2]) polled.takeSession(client);
  await polled.run(HOUR_MS);
  const answered: number[] = [];
  const woken: number[] = [];
  const windowIds = [10, 11, 12];
  const askX = (preferred?: number) =>
    askPanels(Boolean, windowIds, preferred, async (panel) => {
      const replies = windowIds.map(async (windowId, client) => {
        const reply = panelReply({ panel }, { online: polled.owner() === client, windowId });
        if (reply === "silent") return;
        if (reply === "wake") {
          woken.push(client);
          await polled.loops[client]?.retryNow("host");
        }
        answered.push(client);
      });
      await polled.run(panel === "online" ? 0 : CONNECT_MS);
      await Promise.all(replies);
      return answered.length ? { client: answered.at(-1) ?? null } : undefined;
    });
  await polled.run(60_000);
  const online = polled.owner();
  const beforePolls = polled.connects();
  await askX(online === 0 ? 11 : 10);
  check(
    "an X request goes to the online panel and wakes no other panel",
    woken.length === 0 && answered.length === 1 && answered[0] === online && polled.connects() === beforePolls,
    { answered, online, connects: polled.connects() - beforePolls },
  );
  if (online !== null) polled.drop(online);
  answered.length = 0;
  const preferredClient = online === 0 ? 1 : 0;
  await askX(windowIds[preferredClient]);
  check(
    "an X request with no online panel wakes only the panel of its window",
    woken.join() === String(preferredClient) &&
      answered.join() === String(preferredClient) &&
      polled.owner() === preferredClient,
    { woken, answered, preferredClient },
  );
  answered.length = 0;
  woken.length = 0;
  polled.drop(preferredClient);
  await askX();
  check("an X request with no window wakes one panel", woken.join() === "2" && answered.join() === "2", {
    woken,
    answered,
  });

  const routeAfter = (...states: ("connecting" | "online" | "offline")[]) => {
    let onlineHostId: string | null = null;
    for (const state of states) onlineHostId = onlineHostAfter(onlineHostId, { hostId: "host", state });
    const panel = { online: onlineHostId === "host", windowId: 10 };
    return `${panelReply({ panel: "online" }, panel)} ${panelReply({ panel: 10 }, panel)}`;
  };
  const routes = {
    first: routeAfter("connecting"),
    online: routeAfter("connecting", "online"),
    offline: routeAfter("connecting", "online", "offline"),
    again: routeAfter("connecting", "online", "offline", "connecting"),
    moving: routeAfter("connecting", "online", "connecting"),
  };
  check(
    "a panel that connects again waits for its connection before it answers an X request",
    routes.online === "answer answer" &&
      [routes.first, routes.offline, routes.again, routes.moving].every((route) => route === "silent wake"),
    routes,
  );
  check(
    "a late update of another server does not change the online server",
    onlineHostAfter("host", { hostId: "old", state: "offline" }) === "host",
  );

  const twoFocused = createSharedSession(1);
  twoFocused.focus(0);
  twoFocused.takeSession(0);
  for (let drop = 0; drop < 8; drop += 1) {
    twoFocused.drop(0);
    await twoFocused.run(4_800 + CONNECT_MS);
  }
  check("a focused window waits at most 4.8 s after short connections", twoFocused.connects() === 8, {
    connects: twoFocused.connects(),
  });

  for (const focused of [true, false]) {
    const healthy = createSharedSession(1);
    healthy.focus(focused ? 0 : null);
    healthy.takeSession(0);
    let reconnected = 0;
    for (let drop = 0; drop < 5; drop += 1) {
      await healthy.run(60_000);
      const before = healthy.connects();
      healthy.drop(0);
      await healthy.run(focused ? 0 : 500);
      if (healthy.connects() === before + 1) reconnected += 1;
    }
    check(
      focused
        ? "a focused window reconnects at once after each drop of a healthy connection"
        : "a window without focus reconnects in 0.5 s after each drop of a healthy connection",
      reconnected === 5,
      { reconnected },
    );
  }

  let releaseLoad: () => void = () => {};
  const midLoadTimers: number[] = [];
  const midLoad = createReconnectLoop({
    async connectAgain(_hostId, connected) {
      connected();
      midLoad.online();
      await new Promise<void>((done) => {
        releaseLoad = done;
      });
    },
    fail: () => undefined,
    timers: (_run, delayMs) => {
      midLoadTimers.push(delayMs);
      return () => undefined;
    },
    random: () => 0,
  });
  void midLoad.reconnect("host");
  await settle();
  midLoad.offline("host");
  releaseLoad();
  await settle();
  check("a drop while the panel still loads schedules a new try", midLoadTimers.length === 1, { midLoadTimers });

  const passed = checks.every((entry) => entry.passed);
  await mkdir(OUT, { recursive: true });
  const report = join(OUT, "report.json");
  await writeFile(report, `${JSON.stringify({ status: passed ? "passed" : "failed", checks }, null, 2)}\n`);
  for (const entry of checks) process.stdout.write(`${entry.passed ? "PASS" : "FAIL"} ${entry.name}\n`);
  process.stdout.write(`${report}\n`);
  process.exit(passed ? 0 : 1);
}

await run();
