import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AgentEvent, AgentRuntimeSnapshot } from "@openbot/contracts/ipc";
import type { CauseCode } from "@openbot/telemetry";
import { Effect, Exit, Schema, Scope } from "effect";
import type { AgentProvider } from "../agent-client";
import type { AgentStore } from "../agent-store";
import { causeHelpers } from "../effect-boundary";
import type { ModelAccountUsage } from "./account-usage";
import { ModelRecovery, type ReturnCheck, refusedWindowReset, spentWindowReset } from "./model-recovery";
import { agentProviderAccount as accountOf, providerForAgent } from "./thread-items";

export const USAGE_LIMIT_METHOD = "openbot/usageLimit";

export const BACKUP_WAIT_RETURN_CAUSE = "backup-wait";

export function returnsAfterProviderError(cause: string | undefined): boolean {
  return cause === "provider-error" || cause === BACKUP_WAIT_RETURN_CAUSE;
}

const USAGE_LIMIT_RECHECK_MS = 15 * 60_000;

const BLIND_RECHECK_MAX_MS = 60 * 60_000;

const RESET_GRACE_MS = 30_000;

const PROVIDER_FAILURE_HOLD_MS = 10 * 60_000;

const HELD_BACKUP_TRIAL_MS = 5 * 60_000;

const REFUSED_CREDENTIAL_HOLD_MAX_MS = 60 * 60_000;

const MOVE_UP_HOLD_MAX_MS = 4 * 60 * 60_000;

const ACCOUNT_REFUSALS: ReadonlySet<CauseCode> = new Set(["authentication", "model_not_found"]);

const TURN_FAILURE_CAUSES: ReadonlySet<CauseCode> = new Set([
  "provider_unavailable",
  "provider_internal_error",
  "network",
  "timeout",
  "invalid_request",
  "empty_answer",
  "provider_exited",
]);

const MAX_TIMER_MS = 2_147_483_647;

const RETURN_READ_TIMEOUT_MS = 10_000;

export interface UsageLimitHooks {
  emit(event: AgentEvent): void;
  emitRuntimeSnapshot(): void;
  scheduleDrain(agentId: string): void;
  readUsage(
    provider: AgentProvider,
    model: string,
    accountId: string | null,
  ): Effect.Effect<ModelAccountUsage | null, UsageReadFailed>;
  held(agentIds: readonly string[]): Effect.Effect<void>;
  waits(agentId: string): boolean;
  released(limit: UsageLimitKey): Effect.Effect<void>;
  signInCoversAccount(provider: AgentProvider): boolean;
  readsUsage(provider: AgentProvider): boolean;
  offeredNoMore(limit: UsageLimitKey): void;
}

export interface UsageLimitGateOptions {
  store: AgentStore;
  hooks: UsageLimitHooks;
}

export interface UsageLimitKey {
  provider: AgentProvider;
  accountId: string | null;
  model: string;
}

export type RunAccount = Pick<UsageLimitKey, "provider" | "accountId">;

export function runAccountOf(agent: { provider: AgentProvider; providerAccountId?: string | undefined }): RunAccount {
  return { provider: providerForAgent(agent), accountId: accountOf(agent) };
}

interface ProviderFailure extends UsageLimitKey {
  onlyAgentId: string | null;
  noAnswer: boolean;
  failedAt: number;
  endsAt: number;
  spent: boolean;
  refused: boolean;
  notOffered: boolean;
  unlicensed: boolean;
  reason: { agentId: string; text: string } | null;
  usageLimit: boolean;
  fixedHold: boolean;
  timer: ReturnType<typeof setTimeout>;
}

interface MoveUp {
  key: string;
  at: number;
  failed: boolean;
}

interface MoveUpHold {
  failures: number;
  startedAt: number;
  endsAt: number;
}

export type HigherBackupCheck = ReturnCheck | "unproven";

interface Refusal {
  count: number;
  endsAt: number;
}

interface NotOfferedStreak {
  holds: number;
  inRow: number;
}

interface UsageLimit extends UsageLimitKey {
  resetsAt: number | null;
  resetFromUsage: boolean;
  readBlind: boolean;
  unannounced: boolean;
  backupWait: boolean;
  providerTexts: Map<string, string>;
  creditsRefused: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

export class UsageLimitGate {
  readonly #store: AgentStore;
  readonly #hooks: UsageLimitHooks;
  readonly #limits = new Map<string, UsageLimit>();
  #scope = Scope.makeUnsafe();
  readonly #announced = new Set<AgentProvider>();
  readonly #failures = new Map<string, ProviderFailure>();
  readonly #refusals = new Map<string, Refusal>();
  readonly #notOfferedStreaks = new Map<string, NotOfferedStreak>();
  readonly #tries = new Map<string, string>();
  readonly #lastAttempts = new Map<string, number>();
  readonly #trials = new Map<string, string>();
  readonly #readReleased = new Map<string, number>();
  readonly #blindRechecks = new Map<string, number>();
  readonly #movesUp = new Map<string, MoveUp>();
  readonly #moveUpHolds = new Map<string, MoveUpHold>();
  readonly #turnFailedAt = new Map<string, number>();
  readonly #recovery: ModelRecovery;

  constructor(options: UsageLimitGateOptions) {
    this.#store = options.store;
    this.#hooks = options.hooks;
    this.#recovery = new ModelRecovery({
      hooks: {
        readUsage: (limit) => options.hooks.readUsage(limit.provider, limit.model, limit.accountId),
        readsUsage: (provider) => options.hooks.readsUsage(provider),
        available: (limit) => options.hooks.released(limit),
      },
    });
  }

  mayDrain(agentId: string): boolean {
    const agent = this.#agent(agentId);
    return !agent || !this.#limits.has(limitKey(providerForAgent(agent), accountOf(agent), agent.model));
  }

  waitsForBackup(agentId: string): boolean {
    const agent = this.#agent(agentId);
    return (
      agent !== undefined &&
      this.#limits.get(limitKey(providerForAgent(agent), accountOf(agent), agent.model))?.backupWait === true
    );
  }

  retry(agentId: string): void {
    const agent = this.#agent(agentId);
    if (!agent) return;
    const key = limitKey(providerForAgent(agent), accountOf(agent), agent.model);
    if (this.#limits.has(key)) this.#tries.set(agentId, key);
  }

  chosen(agentId: string, limit: UsageLimitKey): void {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    this.#movesUp.delete(agentId);
    if (this.isFailed(limit, agentId) && !this.#limits.has(key)) this.#tries.set(agentId, key);
  }

  passesOver(agentId: string): boolean {
    const agent = this.#agent(agentId);
    if (!agent) return false;
    const limit = { provider: providerForAgent(agent), accountId: accountOf(agent), model: agent.model };
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    const move = this.#movesUp.get(agentId);
    const failedMoveUp = move?.key === key && move.failed;
    return (failedMoveUp || this.isFailed(limit, agentId)) && this.#tries.get(agentId) !== key;
  }

  failedWithoutLimit(agentId: string): boolean {
    const agent = this.#agent(agentId);
    if (!agent) return false;
    const limit = { ...runAccountOf(agent), model: agent.model };
    const failure = this.#ownFailure(limit, agentId) ?? this.#failureFor(limit, agentId);
    return (
      failure !== undefined &&
      !failure.usageLimit &&
      !failure.spent &&
      !failure.refused &&
      !failure.notOffered &&
      !failure.unlicensed
    );
  }

  mayTry(agentId: string): boolean {
    const agent = this.#agent(agentId);
    return (
      agent !== undefined &&
      this.#tries.get(agentId) === limitKey(providerForAgent(agent), accountOf(agent), agent.model)
    );
  }

  tryStarted(agentId: string): void {
    const agent = this.#agent(agentId);
    if (!agent || this.#tries.get(agentId) === limitKey(providerForAgent(agent), accountOf(agent), agent.model))
      this.#tries.delete(agentId);
  }

  mayTrial(limit: UsageLimitKey, agentId: string | null): boolean {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    if (this.hasOwnFailure(limit, agentId)) return false;
    const failure = this.#failures.get(key);
    if (failure === undefined && !this.#limits.has(key)) return false;
    if (
      failure !== undefined &&
      (!failure.usageLimit || failure.spent || failure.refused || failure.notOffered || failure.unlicensed)
    )
      return false;
    return (
      !this.#recovery.holds(key) &&
      this.#limits.get(key)?.resetFromUsage !== true &&
      this.#refusedAccount(limit) === undefined &&
      Date.now() - (this.#lastAttempts.get(key) ?? 0) >= HELD_BACKUP_TRIAL_MS
    );
  }

  trialStarted(agentId: string, limit: UsageLimitKey): void {
    if (!this.mayTrial(limit, agentId)) return;
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    this.#lastAttempts.set(key, Date.now());
    this.#trials.set(key, agentId);
    this.#tries.set(agentId, key);
  }

  isLimited(limit: UsageLimitKey): boolean {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    return this.#limits.has(key) || this.#recovery.holds(key);
  }

  reachedLimit(limit: UsageLimitKey, agentId: string): { endsAt: number | null } | null {
    const held = this.#limits.get(limitKey(limit.provider, limit.accountId, limit.model));
    if (held?.backupWait) return null;
    if (held) return { endsAt: held.resetsAt === null ? null : held.resetsAt * 1_000 + RESET_GRACE_MS };
    return this.isLimited(limit) || this.isUsageLimitFailure(limit, agentId) ? { endsAt: null } : null;
  }

  returnCheck(limit: UsageLimitKey): ReturnCheck {
    return this.#recovery.returnCheck(limitKey(limit.provider, limit.accountId, limit.model), limit);
  }

  higherBackupCheck(agentId: string, limit: UsageLimitKey): HigherBackupCheck {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    const holds = [key, agentHoldKey(key, agentId)].map((holdKey) => this.#moveUpHolds.get(holdKey)?.endsAt ?? 0);
    if (Math.max(...holds) > Date.now()) return "wait";
    const ownFailed = this.#turnFailedAt.has(agentHoldKey(key, agentId));
    if (ownFailed && !this.#recovery.seen(key)) return "unproven";
    const check = this.returnCheck(limit);
    return check === "confirmed" && (ownFailed || this.#recovery.lastFailed(key)) ? "unproven" : check;
  }

  moved(agentId: string, limit: UsageLimitKey, up: boolean): void {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    if (up) this.#movesUp.set(agentId, { key, at: Date.now(), failed: false });
    else if (this.#movesUp.get(agentId)?.key === key) this.#movesUp.delete(agentId);
  }

  movedUpTo(agentId: string, model: string | null, run?: RunAccount): boolean {
    const key = this.failureKey(agentId, model, run);
    return key !== null && this.#movesUp.get(agentId)?.key === key;
  }

  moveUpFailed(agentId: string, model: string | null, run?: RunAccount, onlyAgent = true): void {
    const key = this.failureKey(agentId, model, run);
    const move = this.#movesUp.get(agentId);
    if (key === null || move?.key !== key || move.failed) return;
    move.failed = true;
    const holdKey = onlyAgent ? agentHoldKey(key, agentId) : key;
    const last = this.#moveUpHolds.get(holdKey);
    if (last && move.at <= last.startedAt) return;
    const failures = (last?.failures ?? 0) + 1;
    const startedAt = Date.now();
    const hold = Math.min(MOVE_UP_HOLD_MAX_MS, PROVIDER_FAILURE_HOLD_MS * 2 ** failures);
    this.#moveUpHolds.set(holdKey, { failures, startedAt, endsAt: startedAt + hold });
  }

  failureKey(agentId: string, model: string | null = null, run?: RunAccount): string | null {
    const agent = this.#agent(agentId);
    if (!agent) return null;
    const { provider, accountId } = run ?? runAccountOf(agent);
    return limitKey(provider, accountId, model ?? agent.model);
  }

  isFailed(limit: UsageLimitKey, agentId: string | null): boolean {
    return this.#failureFor(limit, agentId) !== undefined || this.#refusedAccount(limit) !== undefined;
  }

  hasOwnFailure(limit: UsageLimitKey, agentId: string | null): boolean {
    return this.#ownFailure(limit, agentId) !== undefined;
  }

  endedWithNoAnswer(limit: UsageLimitKey, agentId: string): boolean {
    return this.#ownFailure(limit, agentId)?.noAnswer === true;
  }

  failureReason(limit: UsageLimitKey, agentId: string): string | null {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    const held = this.#limits.get(key);
    if (held) return held.providerTexts.get(agentId) ?? null;
    const reason = (this.#ownFailure(limit, agentId) ?? this.#failureFor(limit, agentId))?.reason;
    return reason?.agentId === agentId ? reason.text : null;
  }

  fixedReturnMinutes(limit: UsageLimitKey, agentId: string): number | null {
    const own = this.#ownFailure(limit, agentId);
    const failure = this.#failureFor(limit, agentId);
    if (own && failure !== own) return null;
    if (!failure?.fixedHold || this.isLimited(limit) || this.#refusedAccount(limit) !== undefined) return null;
    const minutes = Math.round((failure.endsAt - Date.now()) / 60_000);
    return minutes === PROVIDER_FAILURE_HOLD_MS / 60_000 ? minutes : null;
  }

  isSpent(limit: UsageLimitKey): boolean {
    return this.#failures.get(limitKey(limit.provider, limit.accountId, limit.model))?.spent === true;
  }

  isUnlicensed(limit: UsageLimitKey): boolean {
    return this.#failures.get(limitKey(limit.provider, limit.accountId, limit.model))?.unlicensed === true;
  }

  isUsageLimitFailure(limit: UsageLimitKey, agentId: string): boolean {
    if (this.hasOwnFailure(limit, agentId)) return false;
    return this.#failures.get(limitKey(limit.provider, limit.accountId, limit.model))?.usageLimit === true;
  }

  backupWaitEnd(backups: readonly UsageLimitKey[], agentId: string): number | null {
    const now = Date.now();
    const ends = backups.flatMap((limit) => {
      const key = limitKey(limit.provider, limit.accountId, limit.model);
      const reached = this.#limits.get(key);
      const failure = this.#failures.get(key);
      const ownFailure = this.#ownFailure(limit, agentId);
      const refusal = this.#refusedAccount(limit);
      if (!reached && !failure && !ownFailure && !refusal) return [];
      const endsAt = Math.max(
        failure?.endsAt ?? 0,
        ownFailure?.endsAt ?? 0,
        refusal?.endsAt ?? 0,
        reached ? (reached.resetsAt ?? Number.POSITIVE_INFINITY) * 1_000 : 0,
      );
      return endsAt > now ? [endsAt] : [];
    });
    return ends.length > 0 ? Math.ceil(Math.min(now + PROVIDER_FAILURE_HOLD_MS, ...ends) / 1_000) : null;
  }

  failed(
    agentId: string,
    model: string | null = null,
    resetDelayMs: number | null = null,
    spent = false,
    refused = false,
    notOffered = false,
    reason: string | null = null,
    unlicensed = false,
    usageLimit = false,
    run?: RunAccount,
    cause: CauseCode | null = null,
  ): void {
    const agent = this.#agent(agentId);
    if (!agent) return;
    const { provider, accountId } = run ?? runAccountOf(agent);
    const turnModel = model ?? agent.model;
    const key = limitKey(provider, accountId, turnModel);
    const accountFailure = spent || refused || notOffered || unlicensed || usageLimit || resetDelayMs !== null;
    if (!accountFailure && cause !== null && TURN_FAILURE_CAUSES.has(cause)) {
      this.#turnFailed(agentId, { provider, accountId, model: turnModel }, reason, cause === "empty_answer");
      this.moveUpFailed(agentId, model, run);
      return;
    }
    const holdKey = agentHoldKey(key, agentId);
    const ownFailure = this.#failures.get(holdKey);
    if (ownFailure) clearTimeout(ownFailure.timer);
    this.#failures.delete(holdKey);
    this.#turnFailedAt.delete(holdKey);
    const previous = this.#failures.get(key);
    const trialAgent = this.#trials.get(key);
    this.#trials.delete(key);
    const trialFailed =
      trialAgent === agentId &&
      previous !== undefined &&
      usageLimit &&
      !spent &&
      !refused &&
      !notOffered &&
      !unlicensed;
    if (!trialFailed)
      this.#recovery.blocked(
        key,
        { provider, accountId, model: turnModel },
        usageLimit || spent,
        resetDelayMs === null ? null : Date.now() + resetDelayMs + RESET_GRACE_MS,
      );
    this.moveUpFailed(agentId, model, run, false);
    if (usageLimit) this.#lastAttempts.set(key, Date.now());
    if (this.#tries.get(agentId) === key) this.#tries.delete(agentId);
    if (previous) clearTimeout(previous.timer);
    const hold = Math.max(
      refused
        ? this.#refusedHold(key, previous?.refused === true && previous.endsAt > Date.now())
        : usageLimit
          ? this.#recovery.untimedHoldMs(key)
          : PROVIDER_FAILURE_HOLD_MS,
      (resetDelayMs ?? 0) + RESET_GRACE_MS,
    );
    const endsAt =
      notOffered || unlicensed
        ? Number.POSITIVE_INFINITY
        : trialFailed
          ? previous.endsAt
          : Math.max(previous?.endsAt ?? 0, Date.now() + hold);
    this.#failures.set(key, {
      provider,
      accountId,
      model: turnModel,
      onlyAgentId: null,
      noAnswer: false,
      failedAt: Date.now(),
      endsAt,
      spent: spent || previous?.spent === true,
      refused: refused || previous?.refused === true,
      notOffered: notOffered || previous?.notOffered === true,
      unlicensed: unlicensed || previous?.unlicensed === true,
      reason: reason ? { agentId, text: reason } : null,
      usageLimit,
      fixedHold:
        previous === undefined &&
        ownFailure === undefined &&
        resetDelayMs === null &&
        !spent &&
        !refused &&
        !notOffered &&
        !unlicensed &&
        !usageLimit,
      timer: this.#armFailure(key, endsAt),
    });
    this.#hooks.emitRuntimeSnapshot();
  }

  #turnFailed(agentId: string, limit: UsageLimitKey, reason: string | null, noAnswer: boolean): void {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    const holdKey = agentHoldKey(key, agentId);
    const previous = this.#failures.get(holdKey);
    if (previous) clearTimeout(previous.timer);
    if (this.#trials.get(key) === agentId) this.#trials.delete(key);
    if (this.#tries.get(agentId) === key) this.#tries.delete(agentId);
    const failedAt = Date.now();
    this.#turnFailedAt.set(holdKey, failedAt);
    const endsAt = failedAt + PROVIDER_FAILURE_HOLD_MS;
    this.#failures.set(holdKey, {
      ...limit,
      onlyAgentId: agentId,
      noAnswer,
      failedAt,
      endsAt,
      spent: false,
      refused: false,
      notOffered: false,
      unlicensed: false,
      reason: reason ? { agentId, text: reason } : null,
      usageLimit: false,
      fixedHold: previous === undefined,
      timer: this.#armFailure(holdKey, endsAt),
    });
    this.#hooks.emitRuntimeSnapshot();
  }

  #ownFailure(limit: UsageLimitKey, agentId: string | null): ProviderFailure | undefined {
    if (agentId === null) return undefined;
    return this.#failures.get(agentHoldKey(limitKey(limit.provider, limit.accountId, limit.model), agentId));
  }

  #failureFor(limit: UsageLimitKey, agentId: string | null): ProviderFailure | undefined {
    return (
      this.#failures.get(limitKey(limit.provider, limit.accountId, limit.model)) ?? this.#ownFailure(limit, agentId)
    );
  }

  refused(
    agentId: string,
    cause: CauseCode,
    balanceEmpty: boolean,
    model: string | null = null,
    run?: RunAccount,
  ): void {
    const key = this.failureKey(agentId, model, run);
    if (key === null) return;
    const block = { failures: 0, startedAt: Date.now(), endsAt: Number.POSITIVE_INFINITY };
    const movedUp = this.movedUpTo(agentId, model, run);
    if (balanceEmpty || (movedUp && ACCOUNT_REFUSALS.has(cause))) this.#moveUpHolds.set(key, block);
    else if (movedUp && cause === "invalid_request") this.#moveUpHolds.set(agentHoldKey(key, agentId), block);
  }

  notOffered(agentId: string, model: string | null = null, reason: string | null = null, run?: RunAccount): void {
    const agent = this.#agent(agentId);
    if (!agent) return;
    const { provider, accountId } = run ?? runAccountOf(agent);
    const limit = { provider, accountId, model: model ?? agent.model };
    const key = limitKey(provider, accountId, limit.model);
    const previous = this.#failures.get(key);
    const held = previous?.notOffered === true && previous.endsAt > Date.now();
    this.failed(agentId, model, null, false, false, true, reason, false, false, run);
    const failure = this.#failures.get(key);
    if (!failure) return;
    const last = this.#notOfferedStreaks.get(key);
    const streak = { holds: (last?.holds ?? 0) + (held ? 0 : 1), inRow: (last?.inRow ?? 0) + 1 };
    this.#notOfferedStreaks.set(key, streak);
    if (!failure.unlicensed) {
      clearTimeout(failure.timer);
      failure.endsAt =
        Date.now() + Math.min(REFUSED_CREDENTIAL_HOLD_MAX_MS, PROVIDER_FAILURE_HOLD_MS * 2 ** (streak.holds - 1));
      failure.timer = this.#armFailure(key, failure.endsAt);
    }
    if (this.offersNoMore(limit)) this.#hooks.offeredNoMore(limit);
  }

  offersNoMore(limit: UsageLimitKey): boolean {
    const key = limitKey(limit.provider, limit.accountId, limit.model);
    return this.#failures.get(key)?.notOffered === true && (this.#notOfferedStreaks.get(key)?.inRow ?? 0) >= 2;
  }

  #refusedHold(key: string, held: boolean): number {
    const now = Date.now();
    const last = this.#refusals.get(key);
    const count = !last || last.endsAt + REFUSED_CREDENTIAL_HOLD_MAX_MS < now ? 1 : held ? last.count : last.count + 1;
    const hold = Math.min(REFUSED_CREDENTIAL_HOLD_MAX_MS, PROVIDER_FAILURE_HOLD_MS * 2 ** (count - 1));
    this.#refusals.set(key, { count, endsAt: Math.max(last?.endsAt ?? 0, now + hold) });
    return hold;
  }

  #armFailure(key: string, endsAt: number): ReturnType<typeof setTimeout> {
    return setTimeout(
      () => {
        const failure = this.#failures.get(key);
        if (failure && failure.endsAt > Date.now()) failure.timer = this.#armFailure(key, failure.endsAt);
        else Effect.runFork(this.#releaseFailure(key).pipe(Effect.forkIn(this.#scope)));
      },
      Math.min(MAX_TIMER_MS, endsAt - Date.now()),
    );
  }

  limitedAgents(): NonNullable<AgentRuntimeSnapshot["usageLimits"]> {
    return this.#store.list().flatMap((agent) => {
      const limit = this.#limits.get(limitKey(providerForAgent(agent), accountOf(agent), agent.model));
      return limit ? [{ agentId: agent.id, resetsAt: limit.resetsAt }] : [];
    });
  }

  limitedModels(): NonNullable<AgentRuntimeSnapshot["usageLimitedModels"]> {
    return [...this.#limits.values()].slice(0, INPUT_LIMITS.agents).map((limit) => ({
      provider: limit.provider,
      model: limit.model,
      ...(limit.accountId ? { providerAccountId: limit.accountId } : {}),
    }));
  }

  failedModels(): NonNullable<AgentRuntimeSnapshot["failedModels"]> {
    return [...this.#failures.values()]
      .filter((failure) => failure.onlyAgentId === null)
      .slice(0, INPUT_LIMITS.agents)
      .map((failure) => ({
        provider: failure.provider,
        model: failure.model,
        ...(failure.accountId ? { providerAccountId: failure.accountId } : {}),
      }));
  }

  agentFailedModels(): NonNullable<AgentRuntimeSnapshot["agentFailedModels"]> {
    const agentIds = new Set(this.#store.list().map((agent) => agent.id));
    return [...this.#failures.values()]
      .flatMap(({ onlyAgentId, provider, model, accountId }) =>
        onlyAgentId === null || !agentIds.has(onlyAgentId)
          ? []
          : [{ agentId: onlyAgentId, provider, model, ...(accountId ? { providerAccountId: accountId } : {}) }],
      )
      .slice(0, INPUT_LIMITS.hostAgents);
  }

  readonly reached = Effect.fn("UsageLimitGate.reached")(function* (
    this: UsageLimitGate,
    agentId: string,
    resetsAt: number | null,
    model: string | null = null,
    run?: RunAccount,
    backupWait = false,
    creditsRefused = false,
    providerText: string | null = null,
  ) {
    const agent = this.#agent(agentId);
    if (!agent) return;
    const { provider, accountId } = run ?? runAccountOf(agent);
    const turnModel = model ?? agent.model;
    const key = limitKey(provider, accountId, turnModel);
    this.#turnFailedAt.delete(agentHoldKey(key, agentId));
    const trialFailed = this.#trials.get(key) === agentId && this.#limits.has(key);
    this.#trials.delete(key);
    this.#lastAttempts.set(key, Date.now());
    const held = this.#limits.get(key);
    const limit = held ?? {
      provider,
      accountId,
      model: turnModel,
      resetsAt: null,
      resetFromUsage: false,
      readBlind: false,
      unannounced: false,
      backupWait,
      creditsRefused: false,
      providerTexts: new Map<string, string>(),
      timer: null,
    };
    if (providerText) limit.providerTexts.set(agentId, providerText);
    else limit.providerTexts.delete(agentId);
    if (creditsRefused) limit.creditsRefused = true;
    limit.backupWait = backupWait && (held?.backupWait ?? true);
    const future = (value: number | null) => (value !== null && value * 1_000 > Date.now() ? value : null);
    const named = trialFailed ? null : future(resetsAt);
    limit.resetsAt = named ?? future(limit.resetsAt);
    if (named !== null) limit.resetFromUsage = false;
    if (!trialFailed)
      this.#recovery.blocked(
        key,
        { provider, accountId, model: turnModel },
        true,
        limit.resetsAt === null ? null : limit.resetsAt * 1_000 + RESET_GRACE_MS,
      );
    const readReleased = this.#readReleased.get(key);
    this.#readReleased.delete(key);
    if (named !== null && readReleased !== undefined && readReleased * 1_000 > Date.now()) {
      limit.readBlind = true;
      this.#blindRechecks.set(key, (this.#blindRechecks.get(key) ?? -1) + 1);
    } else if (limit.resetsAt === null) limit.readBlind = false;
    if (!limit.readBlind) this.#blindRechecks.delete(key);
    this.#limits.set(key, limit);
    this.#arm(key, limit);
    yield* this.#hooks.held(this.#heldAgents(limit).map((held) => held.id));
    this.#hooks.emitRuntimeSnapshot();
    if (limit.resetsAt !== null) {
      this.#announce(agentId, limit);
      if (limit.creditsRefused) yield* this.#readRefusedCredits(limit).pipe(Effect.forkIn(this.#scope));
      return;
    }
    yield* this.#readReset(key, limit).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          if (this.#limits.get(key) === limit) this.#announce(agentId, limit);
        }),
      ),
      Effect.forkIn(this.#scope),
    );
  }).bind(this);

  readonly spentWindowReset = Effect.fn("UsageLimitGate.spentWindowReset")(function* (
    this: UsageLimitGate,
    agentId: string,
    model: string | null = null,
    run?: RunAccount,
  ) {
    const agent = this.#agent(agentId);
    if (!agent) return null;
    const { provider, accountId } = run ?? runAccountOf(agent);
    const usage = yield* this.#hooks.readUsage(provider, model ?? agent.model, accountId).pipe(
      Effect.timeoutOrElse({ duration: RETURN_READ_TIMEOUT_MS, orElse: () => Effect.succeed(null) }),
      Effect.catch(() => Effect.succeed(null)),
    );
    return usage ? spentWindowReset(usage) : null;
  }).bind(this);

  readonly completed = Effect.fn("UsageLimitGate.completed")(function* (
    this: UsageLimitGate,
    agentId: string,
    model: string | null = null,
    run?: RunAccount,
    turnStartedAt: number | null = null,
  ) {
    const agent = this.#agent(agentId);
    if (!agent) return;
    const { provider, accountId } = run ?? runAccountOf(agent);
    const key = limitKey(provider, accountId, model ?? agent.model);
    const holdKey = agentHoldKey(key, agentId);
    const lastOwnFailureAt = Math.max(
      this.#failures.get(holdKey)?.failedAt ?? 0,
      this.#moveUpHolds.get(holdKey)?.startedAt ?? 0,
    );
    const endsOwnHold = turnStartedAt === null || turnStartedAt >= lastOwnFailureAt;
    if (endsOwnHold) yield* this.#releaseFailure(holdKey);
    const provesAfter = (agentKey: string, failedAt: number) =>
      agentKey.startsWith(agentHoldKey(key, "")) && (turnStartedAt === null || turnStartedAt >= failedAt);
    for (const [agentKey, failedAt] of [...this.#turnFailedAt])
      if (provesAfter(agentKey, failedAt)) this.#turnFailedAt.delete(agentKey);
    for (const [agentKey, wait] of [...this.#moveUpHolds])
      if (wait.endsAt !== Number.POSITIVE_INFINITY && provesAfter(agentKey, wait.startedAt))
        this.#moveUpHolds.delete(agentKey);
    if (!this.#recovery.startedBefore(key, turnStartedAt)) {
      this.#readReleased.delete(key);
      this.#blindRechecks.delete(key);
      this.#refusals.delete(key);
      this.#notOfferedStreaks.delete(key);
      this.#moveUpHolds.delete(key);
      if (endsOwnHold) this.#moveUpHolds.delete(holdKey);
      if (endsOwnHold && this.#movesUp.get(agentId)?.key === key) this.#movesUp.delete(agentId);
      if (this.#recovery.proven(key)) yield* this.#hooks.released({ provider, accountId, model: model ?? agent.model });
      if (this.#limits.has(key)) yield* this.#release(key);
      if (this.#failures.has(key)) yield* this.#releaseFailure(key);
    }
    if (this.#hooks.signInCoversAccount(provider)) {
      const account = limitKey(provider, accountId, "");
      const provesAccount = (refusedKey: string) =>
        refusedKey.startsWith(account) && !this.#recovery.startedBefore(refusedKey, turnStartedAt);
      for (const refusedKey of [...this.#refusals.keys()])
        if (provesAccount(refusedKey)) this.#refusals.delete(refusedKey);
      for (const [refusedKey, failure] of [...this.#failures])
        if (failure.refused && provesAccount(refusedKey)) yield* this.#releaseFailure(refusedKey);
    }
    if (![...this.#limits.values()].some((limit) => limit.provider === provider)) this.#announced.delete(provider);
  }).bind(this);

  readonly accountReset = Effect.fn("UsageLimitGate.accountReset")(function* (
    this: UsageLimitGate,
    provider: AgentProvider,
    accountId: string | null,
  ) {
    const account = limitKey(provider, accountId, "");
    for (const key of [...this.#readReleased.keys()]) if (key.startsWith(account)) this.#readReleased.delete(key);
    for (const key of [...this.#blindRechecks.keys()]) if (key.startsWith(account)) this.#blindRechecks.delete(key);
    this.#forgetMoveUps(account);
    for (const limit of this.#recovery.forgetAccount(account)) yield* this.#hooks.released(limit);
    for (const [key, limit] of [...this.#limits])
      if (limit.provider === provider && limit.accountId === accountId) yield* this.#release(key, true);
  }).bind(this);

  readonly credentialChanged = Effect.fn("UsageLimitGate.credentialChanged")(function* (
    this: UsageLimitGate,
    provider: AgentProvider,
    accountId: string | null,
  ) {
    const account = limitKey(provider, accountId, "");
    this.#forgetMoveUps(account);
    for (const limit of this.#recovery.forgetAccount(account)) yield* this.#hooks.released(limit);
    for (const key of [...this.#refusals.keys()]) if (key.startsWith(account)) this.#refusals.delete(key);
    for (const key of [...this.#notOfferedStreaks.keys()])
      if (key.startsWith(account)) this.#notOfferedStreaks.delete(key);
    for (const key of [...this.#readReleased.keys()]) if (key.startsWith(account)) this.#readReleased.delete(key);
    for (const key of [...this.#blindRechecks.keys()]) if (key.startsWith(account)) this.#blindRechecks.delete(key);
    for (const [key, failure] of [...this.#failures])
      if ((failure.refused || failure.notOffered || failure.unlicensed) && key.startsWith(account))
        yield* this.#releaseFailure(key);
  }).bind(this);

  readonly signedIn = Effect.fn("UsageLimitGate.signedIn")(function* (
    this: UsageLimitGate,
    provider: AgentProvider,
    accountId: string | null,
  ) {
    const account = limitKey(provider, accountId, "");
    for (const [key, failure] of [...this.#failures])
      if (failure.usageLimit && !failure.spent && key.startsWith(account)) yield* this.#releaseFailure(key);
    yield* this.accountReset(provider, accountId);
    yield* this.credentialChanged(provider, accountId);
  }).bind(this);

  readonly dispose = Effect.fn("UsageLimitGate.dispose")(function* (this: UsageLimitGate) {
    for (const limit of this.#limits.values()) if (limit.timer) clearTimeout(limit.timer);
    this.#limits.clear();
    for (const failure of this.#failures.values()) clearTimeout(failure.timer);
    this.#failures.clear();
    this.#refusals.clear();
    this.#notOfferedStreaks.clear();
    this.#tries.clear();
    this.#lastAttempts.clear();
    this.#trials.clear();
    this.#readReleased.clear();
    this.#blindRechecks.clear();
    this.#movesUp.clear();
    this.#moveUpHolds.clear();
    this.#turnFailedAt.clear();
    yield* this.#recovery.dispose();
    this.#announced.clear();
    yield* Scope.close(this.#scope, Exit.void);
    this.#scope = Scope.makeUnsafe();
  }).bind(this);

  announceHeld(agentId: string): void {
    const agent = this.#agent(agentId);
    if (!agent) return;
    const limit = this.#limits.get(limitKey(providerForAgent(agent), accountOf(agent), agent.model));
    if (limit?.unannounced) this.#announce(agentId, limit);
  }

  #agent(agentId: string) {
    return this.#store.list().find((candidate) => candidate.id === agentId);
  }

  #refusedAccount(limit: UsageLimitKey): ProviderFailure | undefined {
    if (!this.#hooks.signInCoversAccount(limit.provider)) return undefined;
    let latest: ProviderFailure | undefined;
    for (const failure of this.#failures.values())
      if (
        failure.refused &&
        failure.provider === limit.provider &&
        failure.accountId === limit.accountId &&
        (!latest || failure.endsAt > latest.endsAt)
      )
        latest = failure;
    return latest;
  }

  #announce(agentId: string, limit: UsageLimit): void {
    if (limit.backupWait || this.#announced.has(limit.provider)) return;
    const waiting = this.#heldAgents(limit).filter((agent) => this.#hooks.waits(agent.id));
    const shown = waiting.find((agent) => agent.id === agentId) ?? waiting[0];
    limit.unannounced = !shown;
    if (!shown) return;
    this.#announced.add(limit.provider);
    this.#hooks.emit({
      type: "usage-limit-reached",
      agentId: shown.id,
      provider: limit.provider,
      resetsAt: limit.resetsAt,
      agentCount: waiting.length,
    });
  }

  #arm(key: string, limit: UsageLimit): void {
    if (limit.timer) clearTimeout(limit.timer);
    const untilReset =
      limit.resetsAt === null ? USAGE_LIMIT_RECHECK_MS : limit.resetsAt * 1_000 - Date.now() + RESET_GRACE_MS;
    const delay = Math.min(untilReset, limit.readBlind ? this.#blindRecheckMs(key) : USAGE_LIMIT_RECHECK_MS);
    limit.timer = setTimeout(
      () => Effect.runFork(this.#fire(key, limit).pipe(Effect.forkIn(this.#scope))),
      Math.max(0, Math.min(delay, MAX_TIMER_MS)),
    );
  }

  #blindRecheckMs(key: string): number {
    return Math.min(BLIND_RECHECK_MAX_MS, USAGE_LIMIT_RECHECK_MS * 2 ** (this.#blindRechecks.get(key) ?? 0));
  }

  readonly #fire = Effect.fn("UsageLimitGate.fire")(function* (this: UsageLimitGate, key: string, limit: UsageLimit) {
    if (this.#limits.get(key) !== limit) return;
    limit.timer = null;
    if (limit.resetsAt !== null && limit.resetsAt * 1_000 + RESET_GRACE_MS <= Date.now()) {
      yield* this.#release(key, true);
      return;
    }
    const known = limit.resetsAt;
    const named = limit.resetFromUsage ? null : known;
    const resetsAt = yield* this.#readReset(key, limit);
    if (this.#limits.get(key) !== limit || limit.timer !== null || typeof resetsAt === "number") return;
    if (resetsAt === null || known === null) {
      if (named !== null) this.#readReleased.set(key, named);
      if (resetsAt === null) this.#recovery.proven(key);
      yield* this.#release(key);
    } else this.#arm(key, limit);
  });

  readonly #readRefusedCredits = Effect.fn("UsageLimitGate.readRefusedCredits")(function* (
    this: UsageLimitGate,
    limit: UsageLimit,
  ) {
    const usage = yield* this.#hooks
      .readUsage(limit.provider, limit.model, limit.accountId)
      .pipe(Effect.catch(() => Effect.succeed(null)));
    if (usage && showsNoCredit(usage)) limit.creditsRefused = false;
  });

  readonly #readReset = Effect.fn("UsageLimitGate.readReset")(function* (
    this: UsageLimitGate,
    key: string,
    limit: UsageLimit,
  ) {
    const named = limit.resetFromUsage ? null : limit.resetsAt;
    const usage = yield* this.#hooks
      .readUsage(limit.provider, limit.model, limit.accountId)
      .pipe(Effect.catch(() => Effect.succeed(null)));
    if (this.#limits.get(key) !== limit) return null;
    if (limit.resetsAt !== null && !limit.resetFromUsage && limit.resetsAt !== named) return limit.resetsAt;
    if (!usage?.limits.some((reading) => reading.primary || reading.secondary)) return undefined;
    const resetsAt = refusedWindowReset(limit.provider, usage, limit.resetsAt, limit.creditsRefused);
    if (showsNoCredit(usage)) limit.creditsRefused = false;
    if (resetsAt === null) return usage.modelWindowUnknown ? undefined : null;
    if (named !== null) {
      this.#arm(key, limit);
      return named;
    }
    const changed = limit.resetsAt !== resetsAt;
    limit.resetsAt = resetsAt;
    limit.resetFromUsage = true;
    this.#recovery.windowRead(key, resetsAt);
    this.#arm(key, limit);
    if (changed) this.#hooks.emitRuntimeSnapshot();
    return resetsAt;
  });

  readonly #release = Effect.fn("UsageLimitGate.release")(function* (this: UsageLimitGate, key: string, reset = false) {
    const limit = this.#limits.get(key);
    if (!limit) return;
    if (limit.timer) clearTimeout(limit.timer);
    this.#limits.delete(key);
    if (!this.#failures.has(key)) this.#forgetTrial(key);
    for (const [agentId, tryKey] of this.#tries) if (tryKey === key) this.#tries.delete(agentId);
    if (reset && ![...this.#limits.values()].some((other) => other.provider === limit.provider))
      this.#announced.delete(limit.provider);
    this.#hooks.emitRuntimeSnapshot();
    for (const agent of this.#heldAgents(limit)) this.#hooks.scheduleDrain(agent.id);
    yield* this.#hooks.released({ provider: limit.provider, accountId: limit.accountId, model: limit.model });
  });

  #forgetMoveUps(account: string): void {
    for (const key of [...this.#moveUpHolds.keys()]) if (key.startsWith(account)) this.#moveUpHolds.delete(key);
    for (const key of [...this.#turnFailedAt.keys()]) if (key.startsWith(account)) this.#turnFailedAt.delete(key);
  }

  #forgetTrial(key: string): void {
    this.#trials.delete(key);
    this.#lastAttempts.delete(key);
  }

  readonly #releaseFailure = Effect.fn("UsageLimitGate.releaseFailure")(function* (this: UsageLimitGate, key: string) {
    const failure = this.#failures.get(key);
    if (!failure) return;
    clearTimeout(failure.timer);
    this.#failures.delete(key);
    const modelKey = limitKey(failure.provider, failure.accountId, failure.model);
    if (!this.#limits.has(modelKey)) {
      if (failure.onlyAgentId === null) this.#forgetTrial(modelKey);
      for (const [agentId, tryKey] of this.#tries)
        if (
          tryKey === modelKey &&
          (failure.onlyAgentId === null
            ? !this.hasOwnFailure(failure, agentId)
            : failure.onlyAgentId === agentId && !this.#failures.has(modelKey))
        )
          this.#tries.delete(agentId);
    }
    if (failure.refused && this.#refusedAccount(failure) === undefined) this.#wakeRefusedAccount(failure);
    this.#hooks.emitRuntimeSnapshot();
    yield* this.#hooks.released({ provider: failure.provider, accountId: failure.accountId, model: failure.model });
  });

  #wakeRefusedAccount(failure: ProviderFailure): void {
    if (!this.#hooks.signInCoversAccount(failure.provider)) return;
    const account = limitKey(failure.provider, failure.accountId, "");
    for (const [agentId, tryKey] of this.#tries)
      if (tryKey.startsWith(account) && !this.#limits.has(tryKey)) this.#tries.delete(agentId);
    for (const agent of this.#store.list()) {
      const returnTo = agent.usageLimitReturn;
      if (returnTo?.provider === failure.provider && accountOf(returnTo) === failure.accountId)
        this.#hooks.scheduleDrain(agent.id);
    }
  }

  #heldAgents(limit: UsageLimit) {
    return this.#store
      .list()
      .filter(
        (agent) =>
          providerForAgent(agent) === limit.provider &&
          accountOf(agent) === limit.accountId &&
          agent.model === limit.model,
      );
  }
}

function limitKey(provider: AgentProvider, accountId: string | null, model: string): string {
  return `${provider}\u0000${accountId ?? ""}\u0000${model}`;
}

function showsNoCredit(usage: ModelAccountUsage): boolean {
  return usage.limits.some((limit) => limit.creditsAvailable === false);
}

function agentHoldKey(key: string, agentId: string): string {
  return `${key}\u0000${agentId}`;
}

export class UsageReadFailed extends Schema.TaggedError<UsageReadFailed>()("UsageReadFailed", {
  cause: Schema.Defect(),
}) {}

export const { rewrap: toUsageReadFailed } = causeHelpers(UsageReadFailed);
