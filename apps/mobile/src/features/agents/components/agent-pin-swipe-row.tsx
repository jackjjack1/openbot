import { useThemeColor } from "heroui-native/hooks";
import type { PropsWithChildren } from "react";
import { ChatDragArea, type useChatDrag } from "@/features/agents/components/chat-drag";
import { useAppDrawer } from "@/features/servers/components/app-drawer-shell";
import { SwipeActionRow } from "@/shared/components/swipe-action-row";
import { useText } from "@/shared/lib/text";
import { Pin, PinOff } from "@/shared/ui/icons";

export function AgentPinSwipeRow({
  agentName,
  pinned = false,
  pinBlocked,
  onPin,
  drag,
  dormant = false,
  children,
}: PropsWithChildren<{
  agentName: string;
  pinned?: boolean;
  pinBlocked: boolean;
  onPin: (withHaptic: boolean) => void;
  drag?: ReturnType<typeof useChatDrag>;
  dormant?: boolean;
}>) {
  const [background, accent, accentForeground, danger, dangerForeground] = useThemeColor([
    "background",
    "accent",
    "accent-foreground",
    "danger",
    "danger-foreground",
  ]);
  const { openingGesture } = useAppDrawer();
  const { t } = useText();
  const foreground = pinBlocked ? dangerForeground : accentForeground;
  return (
    <SwipeActionRow
      openingGesture={openingGesture}
      dragGesture={drag?.gesture}
      dormant={dormant}
      background={background}
      closeLabel={t("mobile.agent.pin.closeAction", { name: agentName })}
      action={{
        label: t(pinned ? "mobile.agent.pin.unpin" : "mobile.agent.pin.pin"),
        accessibilityLabel: t(pinned ? "mobile.agent.pin.unpinNamed" : "mobile.agent.pin.pinNamed", {
          name: agentName,
        }),
        accessibilityHint: pinBlocked ? t("mobile.agent.pin.limitReached") : undefined,
        blocked: pinBlocked,
        background: pinBlocked ? danger : accent,
        foreground,
        icon: pinned ? (
          <PinOff color={String(foreground)} size={22} />
        ) : (
          <Pin color={String(foreground)} fill={String(foreground)} size={22} />
        ),
        onCommit: onPin,
      }}
    >
      {drag ? <ChatDragArea drag={drag}>{children}</ChatDragArea> : children}
    </SwipeActionRow>
  );
}
