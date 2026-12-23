import type { DashboardPageView } from "@openbot/contracts/ipc";
import type { AppFormat } from "@openbot/i18n/mobile";
import { useIsFocused } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import type { ReactNode } from "react";
import { View } from "react-native";
import { cardAgeText, useMinuteClock } from "@/features/dashboard/model/card-age";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { Bot, Clock, Globe, Layers, Lock, type OpenBotIcon } from "@/shared/ui/icons";

const WEEKDAY_RANGE_MS = 6 * 86_400_000;

function upcomingTime(iso: string, now: number, format: AppFormat): string | null {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const clock = { hour: "numeric", minute: "2-digit" } as const;
  if (new Date(time).toDateString() === new Date(now).toDateString()) return format.date(time, clock);
  return time - now < WEEKDAY_RANGE_MS
    ? format.date(time, { weekday: "short", ...clock })
    : format.date(time, { month: "short", day: "numeric", ...clock });
}

function MetaItem({ icon: Icon, children }: { icon?: OpenBotIcon; children: ReactNode }) {
  const [muted] = useThemeColor(["muted"]);
  return (
    <View className="flex-row items-center gap-1">
      {Icon ? <Icon color={String(muted)} size={14} /> : null}
      <Typography.Paragraph className="text-muted" style={typeScale.caption}>
        {children}
      </Typography.Paragraph>
    </View>
  );
}

export function DashboardPageMeta({ page, agentName }: { page: DashboardPageView; agentName: string | undefined }) {
  const text = useText();
  const { t, format } = text;
  const now = useMinuteClock(useIsFocused());
  const next = page.nextRefreshAt ? upcomingTime(page.nextRefreshAt, now, format) : null;
  const updated = cardAgeText(page.updatedAt, now, text);
  const publicState = page.publicOutdated
    ? t("dashboard.doc.publicOutdated")
    : page.protected
      ? t("dashboard.doc.protected")
      : t("dashboard.doc.published");
  return (
    <View className="flex-row flex-wrap gap-x-3 gap-y-1 px-5 pb-3">
      {agentName ? <MetaItem icon={Bot}>{agentName}</MetaItem> : null}
      {page.sources?.length ? <MetaItem icon={Layers}>{format.list(page.sources)}</MetaItem> : null}
      {next ? <MetaItem icon={Clock}>{t("dashboard.doc.nextUpdate", { time: next })}</MetaItem> : null}
      {updated ? <MetaItem>{updated}</MetaItem> : null}
      {page.publicUrl ? <MetaItem icon={page.protected ? Lock : Globe}>{publicState}</MetaItem> : null}
    </View>
  );
}
