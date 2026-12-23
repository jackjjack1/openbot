import { Stack } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import { type MenuAction, MenuView } from "@/shared/components/menu-view";
import { toolbarMenuItems } from "@/shared/components/toolbar-menu-items";
import { useChromeGlass } from "@/shared/lib/chrome-glass";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid } from "@/shared/lib/platform";
import { typeScale } from "@/shared/lib/type-scale";
import type { OpenBotIcon } from "@/shared/ui/icons";

export const ANDROID_BOTTOM_BAR_HEIGHT = 64;
const GROUP_GAP = 8;

type EmailBarIcon = NonNullable<ComponentProps<typeof Stack.Toolbar.Button>["icon"]>;

export type EmailBarItem =
  | {
      kind: "button";
      id: string;
      icon: EmailBarIcon;
      androidIcon: OpenBotIcon;
      label: string;
      disabled?: boolean;
      onPress: () => void;
    }
  | {
      kind: "menu";
      id: string;
      icon: EmailBarIcon;
      androidIcon: OpenBotIcon;
      label: string;
      actions: MenuAction[];
      onAction: (id: string) => void;
    }
  | { kind: "status"; id: string; lines: string[] }
  | { kind: "search"; id: string }
  | { kind: "gap"; id: string }
  | { kind: "spacer"; id: string };

export function AndroidGlassIcon({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
  const glass = useChromeGlass({ shadow: false });
  return (
    <View className="size-12 items-center justify-center">
      <View
        className="size-10 items-center justify-center overflow-hidden rounded-full"
        style={plain ? undefined : glass}
      >
        {children}
      </View>
    </View>
  );
}

function StatusLines({ lines }: { lines: string[] }) {
  return (
    <View className="items-center" accessible accessibilityLiveRegion="polite">
      {lines.map((line, index) => (
        <Typography.Paragraph
          key={line}
          numberOfLines={1}
          className={index === 0 ? "font-medium" : "text-muted"}
          style={typeScale.small}
        >
          {line}
        </Typography.Paragraph>
      ))}
    </View>
  );
}

export function EmailMenuButton({
  label,
  icon: Icon,
  actions,
  onAction,
  plain = false,
}: {
  label: string;
  icon: OpenBotIcon;
  actions: MenuAction[];
  onAction: (id: string) => void;
  plain?: boolean;
}) {
  const { theme } = useUniwind();
  const foreground = String(useThemeColor("foreground"));
  return (
    <MenuView
      colorScheme={theme === "dark" ? "dark" : "light"}
      actions={actions}
      onPressAction={(event) => {
        void haptics.selection();
        onAction(event.nativeEvent.event);
      }}
    >
      <View accessible accessibilityRole="button" accessibilityLabel={label}>
        <AndroidGlassIcon plain={plain}>
          <Icon color={foreground} size={22} />
        </AndroidGlassIcon>
      </View>
    </MenuView>
  );
}

function AndroidBar({ items }: { items: EmailBarItem[] }) {
  const insets = useSafeAreaInsets();
  const foreground = String(useThemeColor("foreground"));
  return (
    <View
      pointerEvents="box-none"
      className="absolute right-0 bottom-0 left-0 flex-row items-center gap-1"
      style={{
        paddingBottom: insets.bottom + 8,
        paddingLeft: insets.left + 12,
        paddingRight: insets.right + 12,
        minHeight: ANDROID_BOTTOM_BAR_HEIGHT + insets.bottom,
      }}
    >
      {items.map((item) => {
        if (item.kind === "gap") return null;
        if (item.kind === "spacer" || item.kind === "search") return <View key={item.id} className="flex-1" />;
        if (item.kind === "status")
          return (
            <View key={item.id} className="flex-1">
              <StatusLines lines={item.lines} />
            </View>
          );
        if (item.kind === "menu")
          return (
            <EmailMenuButton
              key={item.id}
              label={item.label}
              icon={item.androidIcon}
              actions={item.actions}
              onAction={item.onAction}
            />
          );
        const Icon = item.androidIcon;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ disabled: item.disabled === true }}
            disabled={item.disabled}
            android_ripple={{ borderless: true, radius: 20 }}
            style={{ opacity: item.disabled ? 0.38 : 1 }}
            onPress={() => {
              void haptics.impact("soft");
              item.onPress();
            }}
          >
            <AndroidGlassIcon>
              <Icon color={foreground} size={22} />
            </AndroidGlassIcon>
          </Pressable>
        );
      })}
    </View>
  );
}

export function EmailBottomBar({ items }: { items: EmailBarItem[] }) {
  if (isAndroid) return <AndroidBar items={items} />;
  return (
    <Stack.Toolbar placement="bottom">
      {items.map((item) => {
        if (item.kind === "spacer") return <Stack.Toolbar.Spacer key={item.id} />;
        if (item.kind === "search") return <Stack.Toolbar.SearchBarSlot key={item.id} />;
        if (item.kind === "gap") return <Stack.Toolbar.Spacer key={item.id} width={GROUP_GAP} />;
        if (item.kind === "status")
          return (
            <Stack.Toolbar.View key={item.id} hidesSharedBackground>
              <StatusLines lines={item.lines} />
            </Stack.Toolbar.View>
          );
        if (item.kind === "menu")
          return (
            <Stack.Toolbar.Menu key={item.id} icon={item.icon} accessibilityLabel={item.label}>
              {toolbarMenuItems(item.actions, item.onAction)}
            </Stack.Toolbar.Menu>
          );
        return (
          <Stack.Toolbar.Button
            key={item.id}
            icon={item.icon}
            accessibilityLabel={item.label}
            disabled={item.disabled}
            onPress={item.onPress}
          />
        );
      })}
    </Stack.Toolbar>
  );
}
