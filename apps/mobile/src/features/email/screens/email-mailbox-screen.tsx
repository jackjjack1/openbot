import type { EmailOverview } from "@openbot/contracts/ipc";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack, useLocalSearchParams } from "expo-router";
import { Spinner } from "heroui-native";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { View, type ViewInstance } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeIn, LinearTransition, useAnimatedReaction } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SearchBarCommands } from "react-native-screens";
import { scheduleOnRN } from "react-native-worklets";
import {
  ANDROID_BOTTOM_BAR_HEIGHT,
  type EmailBarItem,
  EmailBottomBar,
  EmailMenuButton,
} from "@/features/email/components/email-bottom-bar";
import { EmailPlaceTitle } from "@/features/email/components/email-large-title";
import { EmailFilterChips, EmailSearchField } from "@/features/email/components/email-list-header";
import { EmailInboxPreview } from "@/features/email/components/email-message-body";
import { EmailRefreshCaption, EmailRefreshEnvelope } from "@/features/email/components/email-refresh";
import { EmailSendFlightLayer, EmailSendLine, useMailboxNotice } from "@/features/email/components/email-send-line";
import { EmailStatusNote } from "@/features/email/components/email-status-note";
import { runThreadAction } from "@/features/email/components/email-thread-menu";
import { EmailThreadRow } from "@/features/email/components/email-thread-row";
import { useEmailMailbox, useMailboxState, useVisibleThreads } from "@/features/email/hooks/use-email-mailbox";
import { useEmailRefresh } from "@/features/email/hooks/use-email-refresh";
import { useSenderPictures } from "@/features/email/hooks/use-sender-pictures";
import type { EmailRefreshResult } from "@/features/email/model/email-mailbox-store";
import {
  accountById,
  EMAIL_FILTER_NAMES,
  EMAIL_FILTERS,
  EMAIL_PLACE_NAMES,
  type EmailListItem,
  type EmailPlace,
  folderOf,
  inboxUnread,
  isDraftsFolder,
  placeSources,
  senderLabelIn,
} from "@/features/email/model/email-model";
import {
  openConnect,
  openDraft,
  openMailboxes,
  openNewEmail,
  openSenderFilter,
  openSenders,
  openThreadPage,
} from "@/features/email/model/email-routes";
import { AndroidBlurTarget } from "@/shared/components/android-header-blur";
import { LargeTitleBar, useLargeTitleScroll } from "@/shared/components/large-title";
import type { MenuAction } from "@/shared/components/menu-view";
import { toolbarMenuItems } from "@/shared/components/toolbar-menu-items";
import { isAndroid, isIOS } from "@/shared/lib/platform";
import { type MobileText, useText } from "@/shared/lib/text";
import { CircleAlert, Ellipsis, Inbox, ListFilter, Mail, SquarePen } from "@/shared/ui/icons";

const INITIAL_ROWS = 14;
const NO_KEYS: ReadonlySet<string> = new Set();
const ROW_ENTERING = FadeIn.duration(260);
const ROW_LAYOUT = LinearTransition.duration(260);
const KEEP_POSITION = { minIndexForVisible: 0 };
const itemKey = (item: EmailListItem) => item.key;

function newestAt(items: readonly EmailListItem[]): number {
  return items.reduce((newest, item) => Math.max(newest, Date.parse(item.at)), 0);
}

function useArrivedKeys(items: readonly EmailListItem[], scope: string): ReadonlySet<string> {
  const last = useRef<{ scope: string; keys: ReadonlySet<string>; newest: number } | null>(null);
  const arrived = useMemo(() => {
    const previous = last.current;
    if (!previous || previous.scope !== scope || previous.keys.size === 0) return NO_KEYS;
    const fresh = items.filter((item) => !previous.keys.has(item.key) && Date.parse(item.at) >= previous.newest);
    return fresh.length === 0 ? NO_KEYS : new Set(fresh.map(itemKey));
  }, [items, scope]);
  useEffect(() => {
    last.current = { scope, keys: new Set(items.map(itemKey)), newest: newestAt(items) };
  }, [items, scope]);
  return arrived;
}

function placeName(overview: EmailOverview | null, place: EmailPlace, t: MobileText["t"]): string {
  if (place.kind === "folder")
    return folderOf(overview, place.accountId, place.path)?.name ?? t("mobile.email.place.folder");
  if (place.kind === "tag")
    return overview?.tags.find((tag) => tag.id === place.tagId)?.name ?? t("mobile.email.place.tag");
  return t(EMAIL_PLACE_NAMES[place.kind]);
}

export function EmailMailboxScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const { mailbox, access, overviewQuery } = useEmailMailbox(serverId, { live: true });
  const overview = useMailboxState(mailbox, (state) => state.overview);
  const place = useMailboxState(mailbox, (state) => state.place);
  const query = useMailboxState(mailbox, (state) => state.query);
  const filter = useMailboxState(mailbox, (state) => state.filter);
  const sender = useMailboxState(mailbox, (state) => state.sender);
  const threads = useMailboxState(mailbox, (state) => state.threads);
  const loading = useMailboxState(mailbox, (state) => state.loading);
  const failed = useMailboxState(mailbox, (state) => state.failed);
  const more = useMailboxState(mailbox, (state) => state.more);
  const visible = useVisibleThreads(mailbox);
  const arrived = useArrivedKeys(visible, JSON.stringify([place, query, filter, sender]));
  const scroll = useLargeTitleScroll();
  const notice = useMailboxNotice(mailbox, serverId, scroll);
  const insets = useSafeAreaInsets();
  const blurTarget = useRef<ViewInstance>(null);
  const [listWidth, setListWidth] = useState<number>();
  const [atTop, setAtTop] = useState(true);
  const searchBar = useRef<SearchBarCommands>(null);
  const bottomSearch = isIOS && isLiquidGlassAvailable();
  const pictures = useSenderPictures(serverId);

  const hasAccounts = (overview?.accounts.length ?? 0) > 0;
  const ready = access.available && hasAccounts;
  const { refetch } = overviewQuery;
  const refreshMailbox = useCallback(async (): Promise<EmailRefreshResult> => {
    const [result, counts] = await Promise.all([mailbox.refresh(), refetch()]);
    return counts.isError ? "failed" : result;
  }, [mailbox, refetch]);
  const refresh = useEmailRefresh(scroll, ready, refreshMailbox);

  const title = ready ? placeName(overview, place, t) : t("mobile.email.title");
  const viewedFolder =
    place.kind === "folder" && query === "" ? folderOf(overview, place.accountId, place.path) : undefined;
  const senderLabel = useCallback((address: string) => senderLabelIn(threads, address), [threads]);
  const filtered = query !== "" || filter !== "all" || sender !== null;
  const canMarkAllRead = !filtered && (place.kind === "inbox" || place.kind === "unread" || place.kind === "folder");
  const unreadSources =
    overview && canMarkAllRead ? placeSources(overview, place).filter((entry) => entry.unread > 0) : [];
  const unreadCount =
    place.kind === "inbox" || place.kind === "unread"
      ? inboxUnread(overview)
      : place.kind === "folder"
        ? (folderOf(overview, place.accountId, place.path)?.unread ?? 0)
        : threads.filter((entry) => entry.unread).length;
  const unreadLine =
    unreadCount === 0 ? t("mobile.email.status.noUnread") : t("mobile.email.status.unread", { count: unreadCount });

  const menuContext = useMemo(
    () => ({ overview, drafts: access.drafts, sender, t }),
    [overview, access.drafts, sender, t],
  );
  const open = (item: EmailListItem) => {
    if (access.drafts && isDraftsFolder(overview, item.accountId, item.folderPath)) openDraft(serverId, item);
    else {
      void mailbox.prefetchThread(item);
      openThreadPage(serverId, item);
    }
  };
  const latest = useRef({ open, mailbox, serverId });
  useLayoutEffect(() => {
    latest.current = { open, mailbox, serverId };
  });
  const onOpen = useCallback((item: EmailListItem) => latest.current.open(item), []);
  const onAction = useCallback(
    (item: EmailListItem, id: string) =>
      runThreadAction(id, item, { mailbox: latest.current.mailbox, serverId: latest.current.serverId }),
    [],
  );

  const filterActions: MenuAction[] = [
    {
      id: "filters",
      title: "",
      displayInline: true,
      subactions: EMAIL_FILTERS.map(
        (value): MenuAction => ({
          id: `filter:${value}`,
          title: t(EMAIL_FILTER_NAMES[value]),
          state: filter === value ? "on" : "off",
        }),
      ),
    },
    {
      id: "from-group",
      title: "",
      displayInline: true,
      subactions: [
        {
          id: "from",
          title:
            sender === null
              ? t("mobile.email.filter.from")
              : t("mobile.email.filter.fromName", { name: senderLabel(sender) }),
          image: "person.2",
          state: sender === null ? "off" : "on",
        },
      ],
    },
  ];
  const onFilter = (id: string) => {
    if (id.startsWith("filter:")) {
      const value = EMAIL_FILTERS.find((entry) => `filter:${entry}` === id);
      if (value) mailbox.setFilter(value);
    } else if (id === "from") openSenderFilter(serverId);
  };

  const pageActions: MenuAction[] = [];
  if (canMarkAllRead)
    pageActions.push({
      id: "mark-read",
      title: t("mobile.email.action.markAllRead"),
      image: "checkmark.circle",
      attributes: { disabled: unreadSources.length === 0 },
    });
  if (viewedFolder) pageActions.push({ id: "add-senders", title: t("mobile.email.senders.add"), image: "plus" });
  const showMenu = ready && pageActions.length > 0;
  const onPageAction = (id: string) => {
    if (id === "mark-read") for (const entry of unreadSources) mailbox.markFolderRead(entry.accountId, entry.path);
    else if (id === "add-senders" && viewedFolder) openSenders(serverId, viewedFolder.accountId, viewedFolder.path);
  };

  const barItems: EmailBarItem[] = [
    {
      kind: "menu",
      id: "filter",
      icon: "line.3.horizontal.decrease",
      androidIcon: ListFilter,
      label: filter !== "all" || sender !== null ? t("mobile.email.filter.on") : t("mobile.email.filter.label"),
      actions: filterActions,
      onAction: onFilter,
    },
    ...(bottomSearch
      ? ([
          { kind: "gap", id: "before-search" },
          { kind: "search", id: "search" },
          { kind: "gap", id: "after-search" },
        ] satisfies EmailBarItem[])
      : ([
          { kind: "spacer", id: "before-status" },
          {
            kind: "status",
            id: "status",
            lines: [unreadLine],
          },
          { kind: "spacer", id: "after-status" },
        ] satisfies EmailBarItem[])),
    {
      kind: "button",
      id: "compose",
      icon: "square.and.pencil" as const,
      androidIcon: SquarePen,
      label: t("mobile.email.compose.new"),
      onPress: () => openNewEmail(serverId),
    },
  ];

  const note = !access.online ? (
    <EmailStatusNote icon={Mail} body={t("mobile.email.offline")} />
  ) : !access.available ? (
    <EmailStatusNote icon={Mail} body={t("mobile.email.unsupported")} />
  ) : !overview && overviewQuery.isError ? (
    <EmailStatusNote
      icon={CircleAlert}
      body={t("mobile.email.page.loadFailed")}
      action={{ label: t("common.tryAgain"), onPress: () => void overviewQuery.refetch() }}
    />
  ) : !overview ? (
    <EmailStatusNote loading body={t("mobile.email.list.loading")} />
  ) : !hasAccounts ? (
    access.canManage ? (
      <EmailStatusNote
        icon={Mail}
        title={t("mobile.email.connect.title")}
        body={t("mobile.email.connect.body")}
        action={{ label: t("mobile.email.connect.title"), onPress: () => openConnect(serverId) }}
      />
    ) : (
      <EmailStatusNote icon={Mail} body={t("mobile.email.connect.ask")} />
    )
  ) : visible.length > 0 ? null : loading ? (
    <EmailStatusNote loading body={t("mobile.email.list.loading")} />
  ) : failed ? (
    <EmailStatusNote
      icon={CircleAlert}
      body={t("mobile.email.page.loadFailed")}
      action={{ label: t("common.tryAgain"), onPress: () => mailbox.retry() }}
    />
  ) : filtered ? (
    <EmailStatusNote
      icon={Inbox}
      body={t("mobile.email.list.noMatch")}
      action={{ label: t("mobile.email.list.clear"), onPress: () => mailbox.clearFilters() }}
    />
  ) : (
    <EmailStatusNote icon={Inbox} body={t("mobile.email.list.empty")} />
  );

  const canArchive = place.kind !== "archive";
  const twoAccounts = (overview?.accounts.length ?? 0) > 1;
  const renderItem = ({ item }: { item: EmailListItem }) => {
    const account = accountById(overview, item.accountId);
    return (
      <Animated.View entering={arrived.has(item.key) ? ROW_ENTERING : undefined}>
        <EmailThreadRow
          item={item}
          accountHue={twoAccounts && account ? account.hue : null}
          accountAddress={twoAccounts && account ? account.address : null}
          menuContext={menuContext}
          draft={access.drafts && isDraftsFolder(overview, item.accountId, item.folderPath)}
          pictures={pictures}
          width={listWidth}
          canArchive={canArchive}
          onOpen={onOpen}
          onAction={onAction}
        />
      </Animated.View>
    );
  };

  const largeTitle = (
    <Animated.View style={refresh.titleStyle}>
      <EmailPlaceTitle
        onRefresh={ready ? refresh.start : undefined}
        scroll={scroll}
        title={title}
        caption={
          ready ? (
            <EmailSendLine
              notice={notice.inline}
              serverId={serverId}
              nameFor={senderLabel}
              fallback={<EmailRefreshCaption refresh={refresh} mailbox={mailbox} />}
            />
          ) : undefined
        }
        accessibilityLabel={ready ? t("mobile.email.title.switch", { place: title }) : title}
        onPress={ready ? () => openMailboxes(serverId) : undefined}
      />
    </Animated.View>
  );

  const shownThreads = ready ? visible : [];
  const contentStyle = isIOS ? refresh.listStyle : undefined;
  const { scrolled, titleHeight } = scroll;
  useAnimatedReaction(
    () => titleHeight.get() === 0 || scrolled.get() <= titleHeight.get(),
    (next, previous) => {
      if (next !== previous) scheduleOnRN(setAtTop, next);
    },
  );
  useEffect(() => {
    if (query === "") searchBar.current?.clearText();
  }, [query]);

  return (
    <View className="flex-1 bg-sheet">
      <Stack.Screen options={{ headerTitle: notice.headerTitle }} />
      <EmailInboxPreview
        mailbox={mailbox}
        serverId={serverId}
        first={atTop && !loading && !filtered && place.kind === "inbox" ? shownThreads[0] : undefined}
      />
      {isIOS && ready ? (
        <Stack.SearchBar
          ref={searchBar}
          placeholder={t("mobile.email.search.label")}
          autoCapitalize="none"
          hideWhenScrolling={false}
          hideNavigationBar={false}
          obscureBackground={false}
          onChangeText={(event) => mailbox.setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => mailbox.setQuery("")}
        />
      ) : null}
      {isAndroid ? (
        <Stack.Screen
          options={{
            headerRight: showMenu
              ? () => (
                  <EmailMenuButton
                    label={t("mobile.email.action.more")}
                    icon={Ellipsis}
                    actions={pageActions}
                    onAction={onPageAction}
                  />
                )
              : undefined,
          }}
        />
      ) : showMenu ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={t("mobile.email.action.more")}>
            {toolbarMenuItems(pageActions, onPageAction)}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : null}
      <AndroidBlurTarget target={blurTarget} surface="sheet">
        <GestureDetector gesture={refresh.gesture}>
          <Animated.View className="flex-1" style={isAndroid ? refresh.listStyle : undefined}>
            <Animated.FlatList
              className="flex-1"
              style={{ marginLeft: insets.left, marginRight: insets.right }}
              alwaysBounceVertical={ready}
              contentInsetAdjustmentBehavior={scroll.ownsInset ? "never" : "always"}
              contentContainerClassName="pb-safe-offset-5"
              contentContainerStyle={[
                { flexGrow: 1 },
                scroll.ownsInset ? { paddingTop: scroll.headerHeight } : null,
                isAndroid && ready ? { paddingBottom: insets.bottom + ANDROID_BOTTOM_BAR_HEIGHT + 16 } : null,
              ]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              scrollEventThrottle={16}
              showsVerticalScrollIndicator={false}
              onScroll={refresh.onScroll}
              maintainVisibleContentPosition={
                !atTop && shownThreads.length > 0 && query === "" ? KEEP_POSITION : undefined
              }
              CellRendererComponentStyle={contentStyle}
              itemLayoutAnimation={atTop ? ROW_LAYOUT : undefined}
              removeClippedSubviews={false}
              onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}
              data={shownThreads}
              keyExtractor={itemKey}
              renderItem={renderItem}
              initialNumToRender={INITIAL_ROWS}
              onEndReachedThreshold={0.6}
              onEndReached={() => {
                if (!refresh.active.current) mailbox.loadMore();
              }}
              ListHeaderComponent={
                <Animated.View style={contentStyle}>
                  {largeTitle}
                  {ready ? (
                    <>
                      {isIOS ? null : <EmailSearchField value={query} onChange={(value) => mailbox.setQuery(value)} />}
                      <EmailFilterChips
                        filter={filter}
                        looseSender={sender}
                        senderLabel={senderLabel}
                        onClearFilter={() => mailbox.setFilter("all")}
                        onClearSender={() => mailbox.setSender(null)}
                      />
                    </>
                  ) : null}
                  {shownThreads.length > 0 ? note : null}
                </Animated.View>
              }
              ListEmptyComponent={
                <Animated.View style={contentStyle} className={query === "" ? "flex-1 justify-center pb-24" : "pt-4"}>
                  {note}
                </Animated.View>
              }
              ListFooterComponent={
                ready && visible.length > 0 && (more || loading) ? (
                  <Animated.View style={contentStyle} className="items-center py-4">
                    <Spinner size="sm" />
                  </Animated.View>
                ) : undefined
              }
            />
          </Animated.View>
        </GestureDetector>
      </AndroidBlurTarget>
      {ready ? (
        <View
          pointerEvents="none"
          style={{ position: "absolute", top: scroll.headerHeight, left: insets.left, right: insets.right, height: 68 }}
        >
          <EmailRefreshEnvelope refresh={refresh} />
        </View>
      ) : null}
      <LargeTitleBar
        scroll={scroll}
        title={title}
        subtitleHeight={notice.subtitleHeight}
        surfaceOnScroll
        surface="sheet"
        blurTarget={blurTarget}
      />
      {ready ? <EmailBottomBar items={barItems} /> : null}
      <EmailSendFlightLayer serverId={serverId} />
    </View>
  );
}
