import type { DashboardPageEventAction } from "@openbot/contracts/ipc";
import type { MobileTextKey } from "@openbot/i18n/mobile";
import { Button, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { View } from "react-native";
import { useText } from "@/shared/lib/text";
import { LayoutDashboard } from "@/shared/ui/icons";
import { useChatCardSurface } from "./chat-bubble-fill";
import { useDashboardPageLink } from "./chat-dashboard-links";

const SUBTITLES = {
  created: "mobile.chat.dashboardPage.created",
  updated: "mobile.chat.dashboardPage.updated",
  shown: "mobile.chat.dashboardPage.shown",
} as const satisfies Record<DashboardPageEventAction, MobileTextKey>;

export function ChatDashboardPageCard({
  action,
  pageId,
  title,
}: {
  action: DashboardPageEventAction;
  pageId: string;
  title: string;
}) {
  const { t } = useText();
  const card = useChatCardSurface();
  const foreground = useThemeColor("foreground");
  const openPage = useDashboardPageLink();
  return (
    <View
      className={`w-full max-w-[92%] flex-row items-center gap-3 self-start rounded-[20px] ${card.fillClass} p-3`}
      style={card.style}
    >
      <View className="size-11 items-center justify-center rounded-xl bg-control">
        <LayoutDashboard color={String(foreground)} size={22} />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Typography weight="medium" numberOfLines={2}>
          {title}
        </Typography>
        <Typography type="body-xs" className="text-text-secondary" numberOfLines={1}>
          {t(SUBTITLES[action])}
        </Typography>
      </View>
      {openPage ? (
        <Button
          size="sm"
          className="rounded-[8px]"
          accessibilityLabel={`${t("common.open")} · ${title}`}
          onPress={() => openPage(pageId)}
        >
          <Button.Label className="font-sans font-semibold">{t("common.open")}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
