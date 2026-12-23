import { DASHBOARD_PAGE_ICONS, type DashboardPageIcon } from "@openbot/contracts/ipc";
import { router, useLocalSearchParams } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { View } from "react-native";
import { ChoiceCell } from "@/features/agents/components/agent-appearance-picker";
import { CHANNEL_ICONS } from "@/features/channels/model/channel-icons";
import { DashboardPageGlyph } from "@/features/dashboard/components/dashboard-page-glyph";
import {
  showDashboardPageFailure,
  useDashboardPageChange,
  useDashboardPageList,
} from "@/features/dashboard/model/use-dashboard-pages";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { useText } from "@/shared/lib/text";

const COLUMNS = 5;
const ICON_SIZE = 24;
const CHOICES: readonly (DashboardPageIcon | null)[] = [null, ...DASHBOARD_PAGE_ICONS];

export function DashboardIconScreen() {
  const { t } = useText();
  const { serverId, pageId } = useLocalSearchParams<{ serverId: string; pageId: string }>();
  const { query } = useDashboardPageList(serverId);
  const change = useDashboardPageChange(serverId);
  const [foreground] = useThemeColor(["foreground"]);
  const page = query.data?.pages.find((entry) => entry.id === pageId);
  const current = page?.icon ?? null;

  const choose = (icon: DashboardPageIcon | null) => {
    router.back();
    if (icon !== current) void change({ type: "set-icon", pageId, icon }).catch(showDashboardPageFailure);
  };

  return (
    <SheetScrollView className="bg-sheet" contentContainerClassName="px-5 pb-safe-offset-5 pt-5">
      <View className="flex-row flex-wrap" accessibilityRole="radiogroup" accessibilityLabel={t("dashboard.doc.icon")}>
        {CHOICES.map((icon) => (
          <ChoiceCell
            key={icon ?? "default"}
            columns={COLUMNS}
            label={icon ? t(CHANNEL_ICONS[icon].label) : t("dashboard.doc.iconDefault")}
            checked={icon === current}
            disabled={!page}
            onPress={() => choose(icon)}
          >
            <DashboardPageGlyph icon={icon ?? undefined} color={String(foreground)} size={ICON_SIZE} />
          </ChoiceCell>
        ))}
      </View>
    </SheetScrollView>
  );
}
