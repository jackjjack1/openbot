import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { memo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";
import { HueDot, SenderPicture, TagChip } from "@/features/email/components/email-marks";
import {
  sameThreadMenu,
  type ThreadMenuContext,
  threadMenuActions,
  threadTags,
} from "@/features/email/components/email-thread-menu";
import { type EmailListItem, emailRowTime, type SenderPictures, senderName } from "@/features/email/model/email-model";
import { useAppDrawer } from "@/features/servers/components/app-drawer-shell";
import { type MenuComponentRef, MenuView } from "@/shared/components/menu-view";
import { SwipeActionRow } from "@/shared/components/swipe-action-row";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid, longPressDelay } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { MIRROR_IN_RTL } from "@/shared/lib/text-direction";
import { typeScale } from "@/shared/lib/type-scale";
import { Archive, ChevronRight, Ellipsis, Paperclip, Star } from "@/shared/ui/icons";

const PICTURE_SIZE = 40;
const PICTURE_TOP = 2;
const UNREAD_DOT = 10;

export interface EmailThreadRowProps {
  item: EmailListItem;
  accountHue: number | null;
  accountAddress: string | null;
  menuContext: ThreadMenuContext;
  draft: boolean;
  canArchive: boolean;
  pictures: SenderPictures;
  width: number | undefined;
  onOpen: (item: EmailListItem) => void;
  onAction: (item: EmailListItem, id: string) => void;
}

export const EmailThreadRow = memo(
  EmailThreadRowContent,
  (previous, next) =>
    previous.item === next.item &&
    previous.accountHue === next.accountHue &&
    previous.accountAddress === next.accountAddress &&
    previous.draft === next.draft &&
    previous.canArchive === next.canArchive &&
    previous.pictures === next.pictures &&
    previous.width === next.width &&
    previous.onOpen === next.onOpen &&
    previous.onAction === next.onAction &&
    sameThreadMenu(next.item, previous.menuContext, next.menuContext),
);

function EmailThreadRowContent({
  item,
  accountHue,
  accountAddress,
  menuContext,
  draft,
  canArchive,
  pictures,
  width,
  onOpen,
  onAction,
}: EmailThreadRowProps) {
  const { t, format } = useText();
  const tags = threadTags(item, menuContext);
  const actions = threadMenuActions(item, menuContext, { archive: canArchive });
  const { theme } = useUniwind();
  const { openingGesture } = useAppDrawer();
  const menuRef = useRef<MenuComponentRef | null>(null);
  const [measured, setMeasured] = useState<number>();
  const rowWidth = width ?? measured;
  const [accent, accentForeground, foreground, muted] = useThemeColor([
    "accent",
    "accent-foreground",
    "foreground",
    "muted",
  ]);
  const [control, warning, sheet] = useCSSVariable(["--openbot-bg-control", "--openbot-warning", "--openbot-bg-sheet"]);
  const person = item.sentRecipient ?? item.from;
  const name = senderName(person);
  const time = emailRowTime(item.at, format);
  const archive = (withHaptic: boolean) => {
    if (withHaptic) void haptics.impact("light");
    onAction(item, "archive");
  };
  const colorScheme = theme === "dark" ? ("dark" as const) : ("light" as const);
  const label = [
    item.unread ? t("mobile.email.row.unread") : null,
    draft ? t("mobile.email.row.draft") : null,
    name,
    item.subject,
    item.preview,
    time,
    item.starred ? t("mobile.email.place.starred") : null,
    item.attachments ? t("mobile.email.row.attachments") : null,
    item.count > 1 ? t("mobile.email.row.count", { count: item.count }) : null,
    accountAddress,
    ...tags.map((tag) => tag.name),
  ]
    .filter((part): part is string => Boolean(part))
    .join(", ");

  const row = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityActions={[
        {
          name: item.unread ? "read" : "unread",
          label: t(item.unread ? "mobile.email.action.markRead" : "mobile.email.action.markUnread"),
        },
        {
          name: item.starred ? "unstar" : "star",
          label: t(item.starred ? "mobile.email.action.unstar" : "mobile.email.action.star"),
        },
        ...(canArchive ? [{ name: "archive", label: t("mobile.email.action.archive") }] : []),
      ]}
      onAccessibilityAction={(event) => onAction(item, event.nativeEvent.actionName)}
      className="flex-row py-2.5 pr-4 pl-1.5"
      style={({ pressed }) => ({ width: rowWidth, opacity: pressed ? 0.6 : 1, backgroundColor: String(sheet) })}
      onPress={() => {
        void haptics.selection();
        onOpen(item);
      }}
      delayLongPress={longPressDelay}
      onLongPress={() => {
        void haptics.longPress();
        if (isAndroid) menuRef.current?.show();
      }}
    >
      <View
        className="w-5 items-center gap-1.5"
        style={{ paddingTop: PICTURE_TOP + (PICTURE_SIZE - UNREAD_DOT) / 2 }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {item.unread ? (
          <View
            style={{
              width: UNREAD_DOT,
              height: UNREAD_DOT,
              borderRadius: UNREAD_DOT / 2,
              backgroundColor: String(accent),
            }}
          />
        ) : null}
        {item.starred ? <Star size={12} color={String(warning)} fill={String(warning)} /> : null}
      </View>
      <View className="me-3 ms-0.5" style={{ paddingTop: PICTURE_TOP }}>
        <SenderPicture person={person} pictures={pictures(person.address)} size={PICTURE_SIZE} />
      </View>
      <View
        className="min-w-0 flex-1 gap-0.5"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View className="flex-row items-center gap-1.5">
          <View className="min-w-0 shrink flex-row items-center gap-1.5">
            {draft ? (
              <Typography.Paragraph className="text-danger-text" style={typeScale.body}>
                {t("mobile.email.row.draft")}
              </Typography.Paragraph>
            ) : null}
            <Typography.Paragraph
              className={item.unread ? "shrink font-semibold" : "shrink"}
              numberOfLines={1}
              style={typeScale.body}
            >
              {name}
            </Typography.Paragraph>
            {item.count > 1 ? (
              <View className="rounded-full bg-control px-1.5">
                <Typography.Paragraph className="text-muted" style={typeScale.small}>
                  {format.number(item.count)}
                </Typography.Paragraph>
              </View>
            ) : null}
          </View>
          <View className="flex-1" />
          {item.attachments ? <Paperclip size={13} color={String(muted)} /> : null}
          <Typography.Paragraph className="text-muted" numberOfLines={1} style={typeScale.caption}>
            {time}
          </Typography.Paragraph>
          <ChevronRight size={14} color={String(muted)} style={MIRROR_IN_RTL} />
        </View>
        <View className="flex-row items-center gap-1.5">
          {accountHue !== null ? <HueDot hue={accountHue} size={8} /> : null}
          <Typography.Paragraph className="min-w-0 shrink" numberOfLines={1} style={typeScale.preview}>
            {item.subject}
          </Typography.Paragraph>
        </View>
        {item.preview ? (
          <Typography.Paragraph className="text-muted" numberOfLines={2} style={typeScale.preview}>
            {item.preview}
          </Typography.Paragraph>
        ) : null}
        {tags.length > 0 ? (
          <View className="flex-row flex-wrap gap-1 pt-1">
            {tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} />
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );

  return (
    <View onLayout={width === undefined ? (event) => setMeasured(event.nativeEvent.layout.width) : undefined}>
      <SwipeActionRow
        openingGesture={openingGesture}
        backSwipeWidth={rowWidth}
        background={String(sheet)}
        closeLabel={t("common.close")}
        menu={{
          label: t("mobile.email.swipe.more"),
          icon: <Ellipsis color={String(foreground)} size={22} />,
          background: String(control),
          foreground,
          colorScheme,
          actions,
          onAction: (id) => onAction(item, id),
        }}
        action={
          canArchive
            ? {
                label: t("mobile.email.action.archive"),
                icon: <Archive color={String(accentForeground)} size={22} />,
                background: String(warning),
                foreground: accentForeground,
                onCommit: archive,
              }
            : undefined
        }
      >
        {rowWidth === undefined ? (
          row
        ) : (
          <MenuView
            {...(isAndroid ? { ref: menuRef, colorScheme } : null)}
            shouldOpenOnLongPress
            actions={actions}
            onPressAction={(event) => onAction(item, event.nativeEvent.event)}
          >
            {row}
          </MenuView>
        )}
      </SwipeActionRow>
    </View>
  );
}
