import { Typography } from "heroui-native";
import { View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";
import { type MenuAction, MenuView } from "@/shared/components/menu-view";
import { Ellipsis } from "@/shared/ui/icons";

export function MenuButton({
  label,
  actions,
  disabled,
  iconOnly = false,
  onAction,
}: {
  label: string;
  actions: MenuAction[];
  disabled: boolean;
  iconOnly?: boolean;
  onAction: (id: string) => void;
}) {
  const { theme } = useUniwind();
  const foreground = String(useCSSVariable("--openbot-text-primary"));
  return (
    <MenuView
      colorScheme={theme === "dark" ? "dark" : "light"}
      actions={actions.map((action) => ({ ...action, attributes: { ...action.attributes, disabled } }))}
      onPressAction={({ nativeEvent }) => {
        if (!disabled) onAction(nativeEvent.event);
      }}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        className={`h-10 items-center justify-center rounded-3xl bg-control-active ${iconOnly ? "w-10" : "px-5"}`}
        style={{ opacity: disabled ? 0.45 : 1 }}
      >
        {iconOnly ? (
          <Ellipsis size={20} color={foreground} />
        ) : (
          <Typography.Paragraph type="body-sm" weight="semibold" numberOfLines={1}>
            {label}
          </Typography.Paragraph>
        )}
      </View>
    </MenuView>
  );
}
