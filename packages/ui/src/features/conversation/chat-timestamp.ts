import type { AppFormat } from "@openbot/i18n";
import { currentText } from "../../text";

export interface ChatTimestampOptions {
  compact?: boolean;
}

export function formatChatTimestamp(
  date: Date,
  format: AppFormat = currentText().format,
  options: ChatTimestampOptions = {},
): string {
  const today = new Date();
  const isToday =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  if (options.compact) return format.date(date, compactTimestamp(date, today, isToday));
  return format.date(
    date,
    isToday ? { hour: "2-digit", minute: "2-digit" } : { dateStyle: "medium", timeStyle: "short" },
  );
}

function compactTimestamp(date: Date, today: Date, isToday: boolean): Intl.DateTimeFormatOptions {
  const time: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  if (isToday) return time;
  const year = date.getFullYear() === today.getFullYear() ? undefined : "numeric";
  return { ...time, year, month: "short", day: "numeric" };
}
