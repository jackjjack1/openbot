import type { DashboardPageIcon } from "@openbot/contracts/ipc";
import { CHANNEL_ICONS } from "@/features/channels/model/channel-icons";
import { LayoutDashboard } from "@/shared/ui/icons";

export function DashboardPageGlyph({
  icon,
  color,
  size,
}: {
  icon: DashboardPageIcon | undefined;
  color: string;
  size: number;
}) {
  const Glyph = icon === undefined ? LayoutDashboard : CHANNEL_ICONS[icon].glyph;
  return <Glyph color={color} size={size} />;
}
