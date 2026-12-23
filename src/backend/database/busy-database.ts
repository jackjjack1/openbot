import { sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";

const logger = createOpenBotLogger("busy-database");

const SQLITE_BUSY = 5;
const REPORT_AFTER_MS = 60_000;
const NEW_PERIOD_AFTER_MS = 5 * 60_000;

export function isDatabaseBusy(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error) || error.code !== "ERR_SQLITE_ERROR") return false;
  return "errcode" in error && typeof error.errcode === "number" && (error.errcode & 0xff) === SQLITE_BUSY;
}

interface BusyPeriod {
  since: number;
  lastAt: number;
  reported: boolean;
}

export class BusyDatabasePeriods {
  readonly #periods = new Map<string, BusyPeriod>();

  errorToReport(ownerId: string, error: unknown): Error | null {
    logger.warn("The database was busy; a later try runs the routine", toLogValue(error));
    const now = Date.now();
    const known = this.#periods.get(ownerId);
    const period =
      known && now - known.lastAt < NEW_PERIOD_AFTER_MS ? known : { since: now, lastAt: now, reported: false };
    period.lastAt = now;
    this.#periods.set(ownerId, period);
    if (period.reported || now - period.since < REPORT_AFTER_MS) return null;
    period.reported = true;
    return new Error(sourceText("error.kind.databaseBusy"));
  }

  ended(ownerId: string): void {
    this.#periods.delete(ownerId);
  }
}
