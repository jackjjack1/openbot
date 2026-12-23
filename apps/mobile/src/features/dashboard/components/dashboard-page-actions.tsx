import { Stack, useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Pressable, View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";
import { AndroidBarIcon } from "@/features/workflows/components/workflow-header-actions";
import { type MenuAction, MenuView } from "@/shared/components/menu-view";
import { toolbarMenuItems } from "@/shared/components/toolbar-menu-items";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { EllipsisVertical, MessageCircle, MessagesSquare, type OpenBotIcon } from "@/shared/ui/icons";

export interface HeaderToggle {
  on: boolean;
  onPress: () => void;
}

function AndroidToggle({
  icon: Icon,
  label,
  on,
  onPress,
}: {
  icon: OpenBotIcon;
  label: string;
  on: boolean;
  onPress: () => void;
}) {
  const [foreground, accent] = useCSSVariable(["--openbot-text-primary", "--openbot-accent-text"]).map(String);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      android_ripple={{ borderless: true, radius: 20 }}
      onPress={onPress}
    >
      <AndroidBarIcon>
        <Icon color={on ? accent : foreground} size={22} />
      </AndroidBarIcon>
    </Pressable>
  );
}

export function DashboardPageActions({
  title,
  agent,
  ask,
  comment,
  menu,
  onMenu,
}: {
  title: string;
  agent: string;
  ask: HeaderToggle | null;
  comment: HeaderToggle | null;
  menu: readonly MenuAction[];
  onMenu: (id: string) => void;
}) {
  const { t } = useText();
  const { theme } = useUniwind();
  const foreground = String(useCSSVariable("--openbot-text-primary"));
  const navigation = useNavigation();
  useEffect(() => {
    if (!isAndroid) return;
    return () => navigation.setOptions({ headerRight: undefined });
  }, [navigation]);
  const askLabel = t("dashboard.doc.ask.open", { agent });
  const commentLabel = comment?.on ? t("dashboard.doc.comment.modeOn") : t("dashboard.doc.comment.mode");
  const menuLabel = t("dashboard.doc.options", { title });
  const latest = useRef({ ask, comment, onMenu });
  useLayoutEffect(() => {
    latest.current = { ask, comment, onMenu };
  });
  const press = (toggle: "ask" | "comment") => {
    void haptics.selection();
    latest.current[toggle]?.onPress();
  };
  const pressRef = useRef(press);
  const askOn = ask?.on;
  const commentOn = comment?.on;
  const androidOptions = useMemo(
    () => ({
      headerRight: () => (
        <View className="flex-row items-center">
          {askOn === undefined ? null : (
            <AndroidToggle icon={MessagesSquare} label={askLabel} on={askOn} onPress={() => pressRef.current("ask")} />
          )}
          {commentOn === undefined ? null : (
            <AndroidToggle
              icon={MessageCircle}
              label={commentLabel}
              on={commentOn}
              onPress={() => pressRef.current("comment")}
            />
          )}
          {menu.length > 0 ? (
            <MenuView
              colorScheme={theme === "dark" ? "dark" : "light"}
              actions={[...menu]}
              onPressAction={({ nativeEvent }) => latest.current.onMenu(nativeEvent.event)}
            >
              <View accessible accessibilityRole="button" accessibilityLabel={menuLabel}>
                <AndroidBarIcon>
                  <EllipsisVertical color={foreground} size={22} />
                </AndroidBarIcon>
              </View>
            </MenuView>
          ) : null}
        </View>
      ),
    }),
    [askOn, askLabel, commentOn, commentLabel, menu, menuLabel, theme, foreground],
  );
  if (isAndroid) return <Stack.Screen options={androidOptions} />;
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        icon={ask?.on ? "bubble.left.and.bubble.right.fill" : "bubble.left.and.bubble.right"}
        accessibilityLabel={askLabel}
        hidden={!ask}
        onPress={() => press("ask")}
      />
      <Stack.Toolbar.Button
        icon={comment?.on ? "plus.bubble.fill" : "plus.bubble"}
        accessibilityLabel={commentLabel}
        hidden={!comment}
        onPress={() => press("comment")}
      />
      <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={menuLabel} hidden={menu.length === 0}>
        {toolbarMenuItems(menu, onMenu)}
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}
