import {
  REMOTE_HEALTHY_CONNECTION_MS,
  REMOTE_RETRY_DELAYS_MS,
  remoteCooldownDelay,
} from "@openbot/team-client/remote-recovery";
import { hostProblem } from "./host-connection-error";

export type ReconnectTimers = (run: () => void, delayMs: number) => () => void;

const browserTimers: ReconnectTimers = (run, delayMs) => {
  const timer = setTimeout(run, delayMs);
  return () => clearTimeout(timer);
};

function reconnectDelayMs(tries: number, random: () => number = Math.random): number {
  const fast = REMOTE_RETRY_DELAYS_MS[tries];
  if (fast !== undefined) return fast;
  return remoteCooldownDelay(tries - REMOTE_RETRY_DELAYS_MS.length, random);
}

export function createReconnectLoop(options: {
  connectAgain(hostId: string, connected: () => void): Promise<void>;
  fail(hostId: string, error: unknown): void;
  timers?: ReconnectTimers;
  random?: () => number;
  now?: () => number;
  foreground?: () => boolean;
}) {
  const timers = options.timers ?? browserTimers;
  const now = options.now ?? Date.now;
  const foreground = options.foreground ?? (() => false);
  let generation = 0;
  let tries = 0;
  let shortConnections = 0;
  let onlineAt: number | null = null;
  let droppedWhileRunning = false;
  let running: Promise<void> | null = null;
  let cancelTimer: (() => void) | null = null;
  let waitStartedAt = 0;

  function clearTimer() {
    cancelTimer?.();
    cancelTimer = null;
  }

  function shortConnectionTries(): number {
    const lastFastTry = REMOTE_RETRY_DELAYS_MS.length - 1;
    if (shortConnections === 0) return 0;
    return foreground() ? Math.min(shortConnections - 1, lastFastTry) : lastFastTry + shortConnections - 1;
  }

  function later(hostId: string) {
    const delayMs = reconnectDelayMs(Math.max(tries, shortConnectionTries()), options.random);
    tries += 1;
    clearTimer();
    waitStartedAt = now();
    cancelTimer = timers(() => {
      cancelTimer = null;
      void reconnect(hostId);
    }, delayMs);
  }

  function waitForServer(hostId: string) {
    tries = Math.max(tries, REMOTE_RETRY_DELAYS_MS.length);
    later(hostId);
  }

  function retryAfter(hostId: string, error: unknown): boolean {
    const problem = hostProblem(error);
    if (problem === "server_off") waitForServer(hostId);
    else if (problem === null || problem === "unavailable") later(hostId);
    else return false;
    return true;
  }

  async function connect(hostId: string, current: number) {
    droppedWhileRunning = false;
    try {
      if (current !== generation) return;
      await options.connectAgain(hostId, () => {
        if (current === generation) tries = 0;
      });
      if (current === generation && droppedWhileRunning) later(hostId);
    } catch (error) {
      if (current !== generation) return;
      if (!retryAfter(hostId, error)) options.fail(hostId, error);
    } finally {
      running = null;
    }
  }

  function reconnect(hostId: string): Promise<void> {
    if (running) return running;
    if (cancelTimer) return Promise.resolve();
    const current = generation;
    const attempt = Promise.resolve().then(() => connect(hostId, current));
    running = attempt;
    return attempt;
  }

  function online() {
    clearTimer();
    tries = 0;
    droppedWhileRunning = false;
    onlineAt ??= now();
  }

  function offline(hostId: string) {
    const since = onlineAt;
    onlineAt = null;
    if (since === null) {
      void reconnect(hostId);
      return;
    }
    shortConnections = now() - since < REMOTE_HEALTHY_CONNECTION_MS ? shortConnections + 1 : 0;
    if (running) droppedWhileRunning = true;
    else if (foreground() && shortConnections <= 1) void reconnect(hostId);
    else if (!cancelTimer) later(hostId);
  }

  function reset() {
    clearTimer();
    tries = 0;
    shortConnections = 0;
    onlineAt = null;
  }

  function stop() {
    generation += 1;
    reset();
  }

  function networkRestored(hostId: string | null) {
    if (!cancelTimer || !hostId) return;
    reset();
    void reconnect(hostId);
  }

  function retryNow(hostId: string | null, minimumWaitMs = 0): Promise<void> {
    if (running) return running;
    if (!cancelTimer || !hostId || now() - waitStartedAt < minimumWaitMs) return Promise.resolve();
    clearTimer();
    return reconnect(hostId);
  }

  return { reconnect, retryAfter, waitForServer, online, offline, stop, networkRestored, retryNow };
}
