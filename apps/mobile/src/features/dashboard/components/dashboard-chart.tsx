import type { ChatChartSpec } from "@openbot/contracts/chat-chart";
import { Button, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { ChatDataTable } from "@/features/chat/components/chat-markdown";
import { chatChartReferenceToken, chatChartTable } from "@/features/chat/model/chat-chart-table";
import { ChartView, chartScrolls } from "@/shared/components/chart-view";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { MIRROR_IN_RTL } from "@/shared/lib/text-direction";
import { typeScale } from "@/shared/lib/type-scale";
import { ChartArea, ChevronLeft, ChevronRight, Table2 } from "@/shared/ui/icons";

const PAGE_SIZE = 50;
const NUMBER_FORMAT = { maximumSignificantDigits: 15 } as const;

export function DashboardChartToggle({
  showTable,
  title,
  onToggle,
}: {
  showTable: boolean;
  title: string;
  onToggle: () => void;
}) {
  const { t } = useText();
  const [muted] = useThemeColor(["muted"]);
  const Icon = showTable ? ChartArea : Table2;
  const label = showTable ? t("dashboard.doc.chart") : t("mobile.server.dashboard.dataTable");
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      className="size-8"
      accessibilityLabel={`${label} · ${title}`}
      onPress={() => {
        void haptics.selection();
        onToggle();
      }}
    >
      <Icon color={String(muted)} size={16} />
    </Button>
  );
}

function ChartDataTable({ spec, source }: { spec: ChatChartSpec; source: string }) {
  const { t, format } = useText();
  const [muted] = useThemeColor(["muted"]);
  const [offset, setOffset] = useState(0);
  const count = spec.rows.length;
  const start = offset < count ? offset : 0;
  const end = Math.min(start + PAGE_SIZE, count);
  const table = useMemo(() => {
    const full = chatChartTable(
      spec,
      source,
      (value) => format.number(value, NUMBER_FORMAT),
      t("mobile.chat.chart.forecast"),
    );
    return { ...full, rows: full.rows.slice(start, end) };
  }, [spec, source, format, t, start, end]);
  const reference = chatChartReferenceToken(spec, format.number)?.text;
  return (
    <View className="gap-2">
      {reference ? (
        <Typography.Paragraph className="text-grouped-secondary" style={typeScale.caption}>
          {reference}
        </Typography.Paragraph>
      ) : null}
      {count > PAGE_SIZE ? (
        <View className="flex-row items-center justify-end gap-1">
          <Typography.Paragraph
            className="flex-1 text-grouped-secondary"
            style={typeScale.caption}
            accessibilityLiveRegion="polite"
          >
            {t("dashboard.table.range", {
              first: format.number(start + 1),
              last: format.number(end),
              total: format.number(count),
            })}
          </Typography.Paragraph>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            accessibilityLabel={t("dashboard.table.previous")}
            isDisabled={start === 0}
            onPress={() => setOffset(start - PAGE_SIZE)}
          >
            <ChevronLeft color={String(muted)} size={18} style={MIRROR_IN_RTL} />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            accessibilityLabel={t("dashboard.table.next")}
            isDisabled={end === count}
            onPress={() => setOffset(start + PAGE_SIZE)}
          >
            <ChevronRight color={String(muted)} size={18} style={MIRROR_IN_RTL} />
          </Button>
        </View>
      ) : null}
      <ChatDataTable token={table} />
    </View>
  );
}

function DashboardChartUnavailable({ height }: { height: number }) {
  const { t } = useText();
  return (
    <View className="justify-center" style={{ height }}>
      <Typography.Paragraph className="text-muted">
        {t("mobile.server.dashboard.chartUnavailable")}
      </Typography.Paragraph>
    </View>
  );
}

export function DashboardChart({
  source,
  spec,
  title,
  height,
  showTable,
}: {
  source: string;
  spec: ChatChartSpec | null;
  title: string;
  height: number;
  showTable: boolean;
}) {
  if (spec && showTable) return <ChartDataTable spec={spec} source={source} />;
  return (
    <ChartView
      source={source}
      title={title}
      height={height}
      scroll={chartScrolls(spec?.type ?? null)}
      unavailable={<DashboardChartUnavailable height={height} />}
    />
  );
}
