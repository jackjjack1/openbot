import { decodeHostProviderAccounts, isAccountUsage } from "@openbot/contracts/ipc";
import type { PlanLimits } from "@openbot/team-client/plan-limits";
import { File, Paths } from "expo-file-system";

const SAVED_FILE = "plan-limits-v1.json";

let savedReadings: Map<string, PlanLimits> | null = null;

function savedKey(account: string, serverId: string): string {
  return JSON.stringify([account, serverId]);
}

function savedServerId(key: string): string | null {
  try {
    const parsed = JSON.parse(key);
    return Array.isArray(parsed) && typeof parsed[1] === "string" ? parsed[1] : null;
  } catch {
    return null;
  }
}

function withoutPersonalData(limits: PlanLimits): PlanLimits {
  return {
    usage: limits.usage,
    accounts:
      limits.accounts?.map((entry) => ({
        provider: entry.provider,
        accounts: entry.accounts.map((item) => ({ ...item, email: null, message: null })),
      })) ?? null,
  };
}

function decodeSavedReadings(value: unknown): [string, PlanLimits][] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): [string, PlanLimits][] => {
    if (!Array.isArray(entry) || typeof entry[0] !== "string" || !isAccountUsage(entry[1]?.usage)) return [];
    try {
      const accounts =
        entry[1].accounts === null ? null : decodeHostProviderAccounts({ providers: entry[1].accounts, agents: [] });
      return [[entry[0], { usage: entry[1].usage, accounts: accounts?.providers ?? null }]];
    } catch {
      return [];
    }
  });
}

function loadSavedReadings(): Map<string, PlanLimits> {
  if (savedReadings) return savedReadings;
  savedReadings = new Map();
  try {
    const file = new File(Paths.cache, SAVED_FILE);
    if (file.exists) savedReadings = new Map(decodeSavedReadings(JSON.parse(file.textSync())));
  } catch {}
  return savedReadings;
}

function writeSavedReadings(saved: ReadonlyMap<string, PlanLimits>): void {
  try {
    new File(Paths.cache, SAVED_FILE).writeSync(JSON.stringify([...saved]));
  } catch {}
}

export function savedPlanLimits(account: string, serverId: string): PlanLimits | undefined {
  return loadSavedReadings().get(savedKey(account, serverId));
}

export function savePlanLimits(account: string, serverId: string, limits: PlanLimits): void {
  const saved = loadSavedReadings();
  const key = savedKey(account, serverId);
  const reading = withoutPersonalData(limits);
  if (JSON.stringify(saved.get(key)) === JSON.stringify(reading)) return;
  saved.set(key, reading);
  writeSavedReadings(saved);
}

function keepSavedPlanLimits(test: (serverId: string | null) => boolean): void {
  const saved = loadSavedReadings();
  const removed = [...saved.keys()].filter((key) => !test(savedServerId(key)));
  if (!removed.length) return;
  for (const key of removed) saved.delete(key);
  writeSavedReadings(saved);
}

export function forgetSavedPlanLimits(serverIds: ReadonlySet<string>): void {
  keepSavedPlanLimits((serverId) => serverId === null || !serverIds.has(serverId));
}

export function retainSavedPlanLimits(serverIds: readonly string[]): void {
  keepSavedPlanLimits((serverId) => serverId !== null && serverIds.includes(serverId));
}

export function deleteSavedPlanLimits(): void {
  savedReadings = new Map();
  try {
    const file = new File(Paths.cache, SAVED_FILE);
    if (file.exists) file.delete();
  } catch {}
}
