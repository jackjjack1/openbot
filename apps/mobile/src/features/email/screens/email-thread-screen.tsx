import { EMAIL_LIMITS } from "@openbot/contracts/ipc";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useEffect, useRef } from "react";
import { Pressable, View, type ViewInstance } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { shareDownloadedAttachment } from "@/features/chat/components/attachment-preview";
import {
  ANDROID_BOTTOM_BAR_HEIGHT,
  AndroidGlassIcon,
  type EmailBarItem,
  EmailBottomBar,
} from "@/features/email/components/email-bottom-bar";
import { EmailThreadHeading } from "@/features/email/components/email-large-title";
import { HueDot, TagChip } from "@/features/email/components/email-marks";
import { EmailBodyPending } from "@/features/email/components/email-message-body";
import { EmailThreadMessages } from "@/features/email/components/email-message-card";
import { EmailSendFlightLayer, EmailSendLine, useMailboxNotice } from "@/features/email/components/email-send-line";
import { EmailStatusNote } from "@/features/email/components/email-status-note";
import { moveActions, runThreadAction, senderActions, tagActions } from "@/features/email/components/email-thread-menu";
import { useEmailMailbox, useMailboxState, useVisibleThreads } from "@/features/email/hooks/use-email-mailbox";
import { useSenderPictures } from "@/features/email/hooks/use-sender-pictures";
import {
  accountById,
  type EmailListItem,
  type EmailThreadFile,
  folderLabel,
  roleFolder,
  senderName,
  sentMessages,
  tagsOf,
} from "@/features/email/model/email-model";
import { AndroidBlurTarget } from "@/shared/components/android-header-blur";
import { LargeTitleBar, useLargeTitleScroll } from "@/shared/components/large-title";
import type { MenuAction } from "@/shared/components/menu-view";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import {
  Archive,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Ellipsis,
  FolderInput,
  Mail,
  Reply,
  Star,
  Tag,
} from "@/shared/ui/icons";

const BAR_BUTTONS_RIGHT = 2;

export function EmailThreadScreen() {
  const { t } = useText();
  const { serverId, key } = useLocalSearchParams<{ serverId: string; accountId: string; key: string }>();
  const { mailbox, access, host } = useEmailMailbox(serverId, { live: true });
  const overview = useMailboxState(mailbox, (state) => state.overview);
  const sender = useMailboxState(mailbox, (state) => state.sender);
  const placeKind = useMailboxState(mailbox, (state) => state.place.kind);
  const found = useMailboxState(mailbox, (state) => state.threads.find((entry) => entry.key === key));
  const thread = useMailboxState(mailbox, (state) => (state.thread?.key === key ? state.thread : null));
  const threadLoading = useMailboxState(mailbox, (state) => state.threadLoading);
  const threadFailed = useMailboxState(mailbox, (state) => state.threadFailed);
  const visible = useVisibleThreads(mailbox);
  const pictures = useSenderPictures(serverId);
  const scroll = useLargeTitleScroll();
  const notice = useMailboxNotice(mailbox, serverId, scroll, true);
  const insets = useSafeAreaInsets();
  const blurTarget = useRef<ViewInstance>(null);
  const [warning, foreground] = useThemeColor(["warning", "foreground"]);
  const last = useRef<EmailListItem | undefined>(undefined);
  if (found) last.current = found;
  const candidate = found ?? (last.current?.key === key ? last.current : undefined);
  const item = candidate && access.available && accountById(overview, candidate.accountId) ? candidate : undefined;
  const available = item !== undefined && access.available;

  useEffect(() => {
    if (available) return mailbox.openThread(key);
  }, [available, key, mailbox]);

  const index = visible.findIndex((entry) => entry.key === key);
  const previous = index > 0 ? visible[index - 1] : undefined;
  const next = index >= 0 ? visible[index + 1] : undefined;
  const go = (target: EmailListItem | undefined) => {
    if (!target) return;
    void haptics.selection();
    void mailbox.prefetchThread(target);
    router.setParams({ key: target.key, accountId: target.accountId });
  };
  const leave = (action: () => void) => {
    const neighbor = next ?? previous;
    action();
    if (neighbor) router.setParams({ key: neighbor.key, accountId: neighbor.accountId });
    else router.back();
  };

  const context = { overview, drafts: access.drafts, sender, t };
  const leavesList = (id: string, target: EmailListItem) => {
    if (id === "archive") return true;
    const inboxPath = overview ? roleFolder(overview, target.accountId, "inbox")?.path : undefined;
    if (id === "move-inbox") return inboxPath !== undefined && inboxPath !== target.folderPath;
    return id.startsWith("move:") && id.slice("move:".length) !== target.folderPath;
  };
  const run = (id: string) => {
    if (!item) return;
    if (leavesList(id, item)) leave(() => runThreadAction(id, item, { mailbox, serverId }));
    else runThreadAction(id, item, { mailbox, serverId });
  };

  const account = item ? accountById(overview, item.accountId) : undefined;
  const isInbox = item && overview ? roleFolder(overview, item.accountId, "inbox")?.path === item.folderPath : false;
  const placeLabel = item
    ? isInbox
      ? t("mobile.email.place.inbox")
      : folderLabel(overview, item.accountId, item.folderPath) || item.folderPath
    : "";
  const tags = item ? tagsOf(overview, item.tagIds) : [];
  const loaded = thread?.messages ?? (found && mailbox.cachedMessages(found));
  const messages = loaded ? sentMessages(loaded) : null;
  const nameFor = (address: string) => {
    const lower = address.toLowerCase();
    const person = (messages ?? [])
      .flatMap((message) => [message.from, ...message.to, ...message.cc])
      .find((entry) => entry.address.toLowerCase() === lower);
    return person ? senderName(person) : address;
  };
  const saveFile = async (file: EmailThreadFile) => {
    if (!item || !host) return;
    try {
      if (file.size > EMAIL_LIMITS.fileBytes) throw new Error(t("error.email.tooLarge"));
      const ref = { folderPath: file.ref.folderPath, uid: file.ref.uid };
      await shareDownloadedAttachment(file.name, (uri) =>
        host.attachment({ accountId: item.accountId, ref, part: file.part }, { maxBytes: file.size, file: uri }),
      );
    } catch (error) {
      mailbox.failed(error);
    }
  };

  const moreActions: MenuAction[] = item
    ? [
        {
          id: "reply-group",
          title: "",
          displayInline: true,
          subactions: [
            { id: "replyAll", title: t("mobile.email.action.replyAll"), image: "arrowshape.turn.up.left.2" },
          ],
        },
        {
          id: "flags",
          title: "",
          displayInline: true,
          subactions: [
            item.starred
              ? { id: "unstar", title: t("mobile.email.action.unstar"), image: "star.slash" }
              : { id: "star", title: t("mobile.email.action.star"), image: "star" },
            item.unread
              ? { id: "read", title: t("mobile.email.action.markRead"), image: "envelope.open" }
              : { id: "unread", title: t("mobile.email.action.markUnread"), image: "envelope.badge" },
          ],
        },
      ]
    : [];
  const moveMenu: MenuAction[] = item
    ? [
        ...moveActions(item, context),
        {
          id: "rule-menu-group",
          title: "",
          displayInline: true,
          subactions: [
            {
              id: "rule-menu",
              title: t("mobile.email.action.allFrom", { name: senderName(item.from) }),
              image: "person.2",
              subactions: senderActions(item, context),
            },
          ],
        },
      ]
    : [];
  const barItems: EmailBarItem[] = item
    ? [
        {
          kind: "menu",
          id: "tags",
          icon: "tag",
          androidIcon: Tag,
          label: t("mobile.email.tags.title"),
          actions: tagActions(item, context),
          onAction: run,
        },
        {
          kind: "menu",
          id: "move",
          icon: "folder",
          androidIcon: FolderInput,
          label: t("mobile.email.action.move"),
          actions: moveMenu,
          onAction: run,
        },
        ...(placeKind === "archive"
          ? []
          : [
              {
                kind: "button" as const,
                id: "archive",
                icon: "archivebox" as const,
                androidIcon: Archive,
                label: t("mobile.email.action.archive"),
                onPress: () => run("archive"),
              },
            ]),
        { kind: "spacer", id: "spacer" },
        {
          kind: "button",
          id: "reply",
          icon: "arrowshape.turn.up.left",
          androidIcon: Reply,
          label: t("mobile.email.action.reply"),
          onPress: () => run("reply"),
        },
        {
          kind: "menu",
          id: "more",
          icon: "ellipsis",
          androidIcon: Ellipsis,
          label: t("mobile.email.action.more"),
          actions: moreActions,
          onAction: run,
        },
      ]
    : [];

  const stepButtons = isAndroid ? (
    <Stack.Screen
      options={{
        headerRight: () => (
          <View className="flex-row items-center">
            {[
              { target: previous, label: t("mobile.email.action.previous"), Icon: ChevronUp },
              { target: next, label: t("mobile.email.action.next"), Icon: ChevronDown },
            ].map(({ target, label, Icon }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ disabled: !target }}
                disabled={!target}
                android_ripple={{ borderless: true, radius: 20 }}
                style={{ opacity: target ? 1 : 0.38 }}
                onPress={() => go(target)}
              >
                <AndroidGlassIcon>
                  <Icon color={String(foreground)} size={22} />
                </AndroidGlassIcon>
              </Pressable>
            ))}
          </View>
        ),
      }}
    />
  ) : (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        icon="chevron.up"
        accessibilityLabel={t("mobile.email.action.previous")}
        disabled={!previous}
        onPress={() => go(previous)}
      />
      <Stack.Toolbar.Button
        icon="chevron.down"
        accessibilityLabel={t("mobile.email.action.next")}
        disabled={!next}
        onPress={() => go(next)}
      />
    </Stack.Toolbar>
  );

  const body = !access.online ? (
    <EmailStatusNote icon={Mail} body={t("mobile.email.offline")} />
  ) : !access.available ? (
    <EmailStatusNote icon={Mail} body={t("mobile.email.unsupported")} />
  ) : !item ? (
    <EmailStatusNote icon={Mail} body={t("mobile.email.thread.gone")} />
  ) : messages ? (
    <EmailThreadMessages
      key={key}
      messages={messages}
      reader={{ serverId, accountId: item.accountId, host, files: access.files, templates: access.templates }}
      pictures={pictures}
      onSave={saveFile}
    />
  ) : threadFailed && !threadLoading ? (
    <EmailStatusNote
      icon={CircleAlert}
      body={t("mobile.email.page.loadFailed")}
      action={{ label: t("common.tryAgain"), onPress: () => mailbox.reloadThread(key) }}
    />
  ) : (
    <EmailBodyPending key={key} />
  );

  return (
    <View className="flex-1 bg-sheet">
      <Stack.Screen options={{ headerTitle: notice.headerTitle }} />
      {stepButtons}
      <AndroidBlurTarget target={blurTarget} surface="sheet">
        <Animated.ScrollView
          className="flex-1"
          style={{ marginLeft: insets.left, marginRight: insets.right }}
          alwaysBounceVertical={false}
          contentInsetAdjustmentBehavior={scroll.ownsInset ? "never" : "always"}
          contentContainerClassName="gap-3 pb-safe-offset-5"
          contentContainerStyle={[
            scroll.ownsInset ? { paddingTop: scroll.headerHeight } : null,
            isAndroid && item ? { paddingBottom: insets.bottom + ANDROID_BOTTOM_BAR_HEIGHT + 16 } : null,
          ]}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          onScroll={scroll.onScroll}
        >
          {item ? (
            <EmailThreadHeading scroll={scroll} title={item.subject}>
              <EmailSendLine
                notice={notice.inline}
                serverId={serverId}
                nameFor={nameFor}
                fallback={
                  <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t(item.starred ? "mobile.email.action.unstar" : "mobile.email.action.star")}
                      accessibilityState={{ selected: item.starred }}
                      hitSlop={8}
                      onPress={() => {
                        void haptics.selection();
                        run(item.starred ? "unstar" : "star");
                      }}
                    >
                      <Star
                        size={18}
                        color={item.starred ? String(warning) : String(foreground)}
                        fill={item.starred ? String(warning) : "transparent"}
                      />
                    </Pressable>
                    {account ? <HueDot hue={account.hue} size={8} /> : null}
                    <Typography.Paragraph className="shrink text-muted" numberOfLines={2} style={typeScale.caption}>
                      {[
                        account?.name || account?.address,
                        placeLabel,
                        t("mobile.email.row.count", { count: item.count }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Typography.Paragraph>
                  </View>
                }
              />
              {tags.length > 0 ? (
                <View className="flex-row flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <TagChip key={tag.id} tag={tag} onRemove={() => mailbox.setTag(item.key, tag.id, false)} />
                  ))}
                </View>
              ) : null}
            </EmailThreadHeading>
          ) : null}
          {body}
        </Animated.ScrollView>
      </AndroidBlurTarget>
      <LargeTitleBar
        scroll={scroll}
        title={item?.subject}
        subtitleHeight={notice.subtitleHeight}
        surfaceOnScroll
        surface="sheet"
        blurTarget={blurTarget}
        insetRight={(isAndroid ? 72 : 78) + (BAR_BUTTONS_RIGHT - 1) * (isAndroid ? 48 : 46)}
      />
      {item && access.available ? <EmailBottomBar items={barItems} /> : null}
      <EmailSendFlightLayer serverId={serverId} />
    </View>
  );
}
