import {
  activeDashboardPageId,
  DASHBOARD_CARDS_VIEW,
  type DashboardPageDocument,
  dashboardPageSections,
} from "@openbot/contracts/dashboard-page-document";
import { agentAccessRank, type DashboardCard, type DashboardPageSummary } from "@openbot/contracts/ipc";
import { router, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshControl, useWindowDimensions, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { useAnimatedRef } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DashboardPageLinkContext } from "@/features/chat/components/chat-dashboard-links";
import { DashboardAskBar } from "@/features/dashboard/components/dashboard-ask-bar";
import { DashboardHtmlPage, DashboardPageLoading } from "@/features/dashboard/components/dashboard-html-page";
import { DashboardList } from "@/features/dashboard/components/dashboard-list";
import { DashboardPageActions } from "@/features/dashboard/components/dashboard-page-actions";
import { DashboardPageMeta } from "@/features/dashboard/components/dashboard-page-meta";
import { DashboardPageParts, type PartView } from "@/features/dashboard/components/dashboard-page-parts";
import { DashboardPageTabs } from "@/features/dashboard/components/dashboard-page-tabs";
import { useDashboardPageDraft } from "@/features/dashboard/model/dashboard-page-draft";
import { DASHBOARD_PAGE_PARSER } from "@/features/dashboard/model/dashboard-page-parser";
import { selectDashboardView, useDashboardView } from "@/features/dashboard/model/dashboard-selection";
import { useAgentModelName } from "@/features/dashboard/model/use-agent-model-name";
import { useDashboard } from "@/features/dashboard/model/use-dashboard";
import { useDashboardPageMenu } from "@/features/dashboard/model/use-dashboard-page-menu";
import { useDashboardPage, useDashboardPageList } from "@/features/dashboard/model/use-dashboard-pages";
import { ServerLoadFailedView } from "@/features/servers/components/server-load-failed-view";
import { ServerUnavailableView } from "@/features/servers/components/server-unavailable-view";
import { useServerUnavailableCause } from "@/features/servers/model/server-unavailable-cause";
import { useRemoteChatContent } from "@/features/servers/model/use-remote-chat-content";
import { useAgentAccessLevels } from "@/features/servers/model/use-server-roles";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { LargeTitleScrollView, useLargeTitleScroll } from "@/shared/components/large-title";
import { RetryLine } from "@/shared/components/states/state-views";
import { afterKeyboardDismiss } from "@/shared/lib/after-keyboard-dismiss";
import { composerKeyboardOffset } from "@/shared/lib/composer-metrics";
import { useReducedMotion } from "@/shared/lib/motion";
import { showConfirmSheet } from "@/shared/lib/state-feedback";
import { currentText, useText } from "@/shared/lib/text";
import { LayoutDashboard } from "@/shared/ui/icons";

const EMPTY_ICON_SIZE = 32;
const PART_TOP_ROOM = 140;
const PART_BAR_GAP = 12;
const HEADER_BUTTONS = 3;
const NO_CARDS: readonly DashboardCard[] = [];
const NO_PAGES: readonly DashboardPageSummary[] = [];
const EMPTY_DOCUMENT: DashboardPageDocument = { sections: [], definitions: "", charts: new Map() };
const EXAMPLES = [
  "dashboard.empty.example.usage",
  "dashboard.empty.example.issues",
  "dashboard.empty.example.leads",
] as const;

function DashboardNote({ children }: { children: string }) {
  return (
    <View className="px-5 pt-2">
      <Typography.Paragraph className="text-text-secondary">{children}</Typography.Paragraph>
    </View>
  );
}

function DashboardEmpty({ pagesSupported }: { pagesSupported: boolean }) {
  const { t } = useText();
  const [muted] = useThemeColor(["muted"]);
  const examples = pagesSupported ? [...EXAMPLES, "dashboard.empty.example.page" as const] : EXAMPLES;
  return (
    <View className="items-center gap-3 px-8 pt-16">
      <LayoutDashboard color={String(muted)} size={EMPTY_ICON_SIZE} />
      <Typography.Paragraph weight="semibold">{t("dashboard.empty.title")}</Typography.Paragraph>
      <Typography.Paragraph className="text-center text-text-secondary">
        {t("mobile.server.dashboard.empty")}
      </Typography.Paragraph>
      <Typography.Paragraph className="pt-2 text-muted">{t("dashboard.empty.examples")}</Typography.Paragraph>
      {examples.map((key) => (
        <Typography.Paragraph key={key} className="text-center text-text-secondary">
          {t(key)}
        </Typography.Paragraph>
      ))}
    </View>
  );
}

export function ServerDashboardScreen() {
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  return <ServerDashboard key={serverId} serverId={serverId} />;
}

function useRequestedPage(serverId: string, pages: readonly DashboardPageSummary[] | null) {
  const { pageId } = useLocalSearchParams<{ pageId?: string }>();
  const checked = useRef<string | null>(null);
  useEffect(() => {
    if (!pageId || !pages || checked.current === pageId) return;
    checked.current = pageId;
    if (pages.some((page) => page.id === pageId)) return;
    selectDashboardView(serverId, null);
    showConfirmSheet(currentText().t("dashboard.error.pageDeleted"));
  }, [pageId, pages, serverId]);
}

function ServerDashboard({ serverId }: { serverId: string }) {
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { server, online, supported, query, remove, move, askUpdate, canRefresh, refreshCard } = useDashboard(serverId);
  const { supported: pagesSupported, query: list } = useDashboardPageList(serverId);
  const selected = useDashboardView(serverId);
  const agents = useMobileWorkspaceSelector((workspace) => workspace.agents);
  const access = useAgentAccessLevels(serverId);
  const unavailable = useServerUnavailableCause(serverId, (checks) => checks.canUseDashboard(serverId), "member");
  const remoteContent = useRemoteChatContent(serverId);
  const [refreshing, setRefreshing] = useState(false);
  const [commentingPage, setCommentingPage] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [barHeight, setBarHeight] = useState(0);
  const keyboardHeight = useKeyboardState((state) => (state.isVisible ? state.height : 0));

  const cards = query.data?.cards ?? NO_CARDS;
  const pages = list.data?.pages ?? NO_PAGES;
  const mainPageId = list.data?.mainPageId ?? null;
  const listed = !pagesSupported || list.data !== undefined || list.isFetched;
  const hasCards = query.data === undefined || cards.length > 0;
  const activePageId = activeDashboardPageId(pages, hasCards, selected, mainPageId);
  const pageQuery = useDashboardPage(serverId, activePageId);
  const page = pageQuery.data ?? null;
  useRequestedPage(serverId, list.isFetchedAfterMount && !list.isFetching && list.isSuccess ? pages : null);

  const agentName = useCallback(
    (agentId: string) => agents.find((agent) => agent.serverId === serverId && agent.id === agentId)?.name,
    [agents, serverId],
  );
  const mayChat = useCallback(
    (agentId: string) => !access.limited || agentAccessRank(access.level(agentId) ?? "none") >= agentAccessRank("chat"),
    [access],
  );
  const actionsFor = useCallback(
    (card: DashboardCard) => ({
      agentName: agentName(card.agentId),
      canAct: online && mayChat(card.agentId),
      onRefresh: canRefresh ? refreshCard : undefined,
      onAskUpdate: askUpdate,
      onRemove: (removed: DashboardCard) => void remove(removed),
    }),
    [agentName, online, mayChat, askUpdate, remove, canRefresh, refreshCard],
  );

  const document = useMemo(() => {
    if (page?.markdown === undefined) return EMPTY_DOCUMENT;
    return dashboardPageSections(page.markdown, new Map(), DASHBOARD_PAGE_PARSER);
  }, [page?.markdown]);
  const draft = useDashboardPageDraft(serverId, page, document.sections);
  const readOnly = page === null || !mayChat(page.agentId);
  const pageAgent = page ? agentName(page.agentId) : undefined;
  const agentLabel = pageAgent ?? t("dashboard.doc.agentFallback");
  const commenting = page !== null && page.html === undefined && commentingPage === page.id && !readOnly;
  const openChat = () => {
    if (page) router.push({ pathname: "/chat/[agentId]", params: { agentId: page.agentId, serverId } });
  };
  const menu = useDashboardPageMenu({
    serverId,
    page,
    agentName: pageAgent,
    main: page !== null && page.id === mainPageId,
    canPublish: list.data?.canPublish === true,
    readOnly,
    onOpenChat: openChat,
  });

  const scrollView = useAnimatedRef<Animated.ScrollView>();
  const content = useRef<PartView>(null);
  const partViews = useRef(new Map<string, PartView>());
  const register = useCallback((partId: string, view: PartView | null) => {
    if (view) partViews.current.set(partId, view);
    else partViews.current.delete(partId);
  }, []);
  const scrollToPart = useCallback(
    (partId: string) => {
      const view = partViews.current.get(partId);
      if (!view || !content.current) return;
      view.measureLayout(content.current, (_x, y) =>
        scrollView.current?.scrollTo({ y: Math.max(0, y - PART_TOP_ROOM), animated: !reducedMotion }),
      );
    },
    [reducedMotion, scrollView],
  );
  const showPart = (partId: string) => {
    setHighlighted(partId);
    scrollToPart(partId);
  };
  const { height: windowHeight } = useWindowDimensions();
  const { headerHeight, ownsInset } = useLargeTitleScroll();
  const contentTop = ownsInset ? headerHeight : 0;
  const chosenPart = useRef<string | null>(null);
  useEffect(() => {
    const view = chosenPart.current === null ? undefined : partViews.current.get(chosenPart.current);
    if (barHeight === 0) return;
    chosenPart.current = null;
    view?.measureInWindow((_x, windowY, _width, height) => {
      const covered = windowY + height + PART_BAR_GAP - (windowHeight - barHeight);
      if (covered <= 0 || !content.current) return;
      view.measureLayout(content.current, (_left, contentY) =>
        scrollView.current?.scrollTo({ y: contentTop + contentY - windowY + covered, animated: !reducedMotion }),
      );
    });
  }, [barHeight, windowHeight, contentTop, reducedMotion, scrollView]);
  const partsDraft = {
    ...draft,
    choose: (...choice: Parameters<typeof draft.choose>) => {
      const opensBar = !draft.askOpen && draft.choiceState(choice[0], choice[1], choice[2]) !== "chosen";
      chosenPart.current = opensBar ? choice[0].id : null;
      draft.choose(...choice);
    },
  };
  const editedPartId = draft.editing?.part.id;
  useEffect(() => {
    if (editedPartId && keyboardHeight > 0) scrollToPart(editedPartId);
  }, [editedPartId, keyboardHeight, scrollToPart]);
  const toggleAsk = () => {
    if (draft.askOpen) afterKeyboardDismiss(draft.closeAsk);
    else draft.openAsk();
  };
  const toggleCommenting = () => {
    const nextPage = commenting ? null : (page?.id ?? null);
    afterKeyboardDismiss(() => {
      if (commenting) draft.saveComment();
      setCommentingPage(nextPage);
    });
  };
  const closeBar = () =>
    afterKeyboardDismiss(() => {
      setCommentingPage(null);
      if (draft.editing) draft.closeComment();
      else draft.closeAsk();
    });
  const maySetModel = page !== null && (!access.limited || access.level(page.agentId) === "manage");
  const modelName = useAgentModelName(serverId, page?.agentId ?? null);

  const selectView = useCallback(
    (view: string) => {
      setHighlighted(null);
      setCommentingPage(null);
      selectDashboardView(serverId, view);
    },
    [serverId],
  );
  const openLinkedPage = useCallback(
    (pageId: string) => {
      if (pages.some((entry) => entry.id === pageId)) selectView(pageId);
      else showConfirmSheet(t(list.isSuccess ? "dashboard.error.pageDeleted" : "dashboard.error.load"));
    },
    [pages, list.isSuccess, selectView, t],
  );
  const refresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([
      query.refetch(),
      ...(pagesSupported ? [list.refetch()] : []),
      ...(activePageId === null ? [] : [pageQuery.refetch()]),
    ]).finally(() => setRefreshing(false));
  }, [query, list, pageQuery, pagesSupported, activePageId]);

  const showsContent = query.data !== undefined && listed && (unavailable === null || unavailable === "offline");
  const note: ReactNode = !server ? (
    <DashboardNote>{t("mobile.server.unavailable")}</DashboardNote>
  ) : showsContent ? null : unavailable ? (
    <ServerUnavailableView
      serverId={serverId}
      cause={unavailable}
      message={
        unavailable === "update"
          ? t("mobile.server.dashboard.unsupported")
          : unavailable === "offline"
            ? t("mobile.server.dashboard.reconnect")
            : undefined
      }
    />
  ) : query.isError ? (
    <ServerLoadFailedView
      title={t("mobile.server.dashboard.loadFailed")}
      error={query.error}
      retrying={query.isFetching}
      onRetry={refresh}
    />
  ) : (
    <DashboardNote>{t("mobile.server.dashboard.loading")}</DashboardNote>
  );

  const tabs = showsContent ? (
    <DashboardPageTabs
      pages={pages}
      mainPageId={mainPageId}
      activeView={activePageId ?? DASHBOARD_CARDS_VIEW}
      showCards={cards.length > 0}
      onSelect={selectView}
    />
  ) : null;
  const listFailed = showsContent && list.isFetched && list.data === undefined;
  const onRefresh = supported && online && query.data ? refresh : null;

  if (!showsContent || activePageId === null)
    return (
      <DashboardPageLinkContext value={openLinkedPage}>
        <LargeTitleScrollView
          title={t("mobile.app.route.dashboard")}
          renderScroll={(scrollProps, largeTitle) => (
            <DashboardList
              scrollProps={scrollProps}
              largeTitle={
                <>
                  {largeTitle}
                  {tabs}
                  {listFailed ? (
                    <View className="px-5 pb-3">
                      <RetryLine
                        message={t("dashboard.error.load")}
                        retrying={list.isFetching}
                        onRetry={() => void list.refetch()}
                      />
                    </View>
                  ) : null}
                </>
              }
              note={note ?? (cards.length === 0 ? <DashboardEmpty pagesSupported={pagesSupported} /> : null)}
              cards={cards}
              actionsFor={actionsFor}
              onMove={move}
              refreshing={refreshing}
              onRefresh={onRefresh}
            />
          )}
        />
      </DashboardPageLinkContext>
    );

  const summary = pages.find((entry) => entry.id === activePageId);
  const title = page?.title ?? summary?.title ?? t("mobile.app.route.dashboard");
  const pageFailed = page === null && !pageQuery.isPending;
  const pageNote = page ? null : pageFailed ? (
    <ServerLoadFailedView
      title={t("dashboard.error.load")}
      error={pageQuery.error}
      retrying={pageQuery.isFetching}
      onRetry={refresh}
    />
  ) : online ? (
    <View className="h-40">
      <DashboardPageLoading />
    </View>
  ) : (
    <DashboardNote>{t("mobile.server.dashboard.reconnect")}</DashboardNote>
  );
  const showsHtml = page ? page.html !== undefined : summary?.html === true;
  const barShown =
    page !== null && !readOnly && (draft.askOpen || draft.editing !== null || draft.status !== null || commenting);
  const keyboardRoom = Math.max(0, keyboardHeight - composerKeyboardOffset(insets.bottom));

  return (
    <DashboardPageLinkContext value={openLinkedPage}>
      {page ? (
        <DashboardPageActions
          title={page.title}
          agent={agentLabel}
          ask={readOnly ? null : { on: draft.askOpen, onPress: toggleAsk }}
          comment={readOnly || page.html !== undefined ? null : { on: commenting, onPress: toggleCommenting }}
          menu={menu.actions}
          onMenu={menu.onAction}
        />
      ) : null}
      <View className="flex-1">
        {showsHtml && page?.html === undefined ? (
          <HtmlPageFrame tabs={tabs}>
            {online && !pageFailed ? (
              <View className="flex-1">
                <DashboardPageLoading />
              </View>
            ) : (
              pageNote
            )}
          </HtmlPageFrame>
        ) : page?.html !== undefined ? (
          <HtmlPageFrame tabs={tabs}>
            <DashboardHtmlPage
              key={page.id}
              page={page}
              html={page.html}
              remoteContent={remoteContent}
              bottomInset={insets.bottom}
              coveredBottom={barShown ? barHeight : 0}
              onQuote={readOnly ? undefined : (text) => draft.addText(`“${text}” `)}
              onMessage={readOnly ? undefined : draft.addText}
            />
          </HtmlPageFrame>
        ) : (
          <LargeTitleScrollView
            key={activePageId}
            title={title}
            barButtonsRight={HEADER_BUTTONS}
            renderScroll={(scrollProps, largeTitle) => (
              <Animated.ScrollView
                {...scrollProps}
                ref={scrollView}
                keyboardDismissMode="interactive"
                refreshControl={
                  onRefresh ? (
                    <RefreshControl
                      refreshing={refreshing}
                      onRefresh={onRefresh}
                      progressViewOffset={scrollProps.contentContainerStyle?.paddingTop ?? 0}
                    />
                  ) : undefined
                }
              >
                <View ref={content} collapsable={false}>
                  {largeTitle}
                  {tabs}
                  {page ? (
                    <>
                      <DashboardPageMeta page={page} agentName={pageAgent} />
                      <DashboardPageParts
                        document={document}
                        state={{ draft: partsDraft, readOnly, commenting, highlighted, register }}
                      />
                    </>
                  ) : (
                    pageNote
                  )}
                </View>
                <View style={{ height: barShown ? barHeight + keyboardRoom : 0 }} />
              </Animated.ScrollView>
            )}
          />
        )}
        {barShown && page ? (
          <DashboardAskBar
            draft={draft}
            agent={agentLabel}
            commenting={commenting}
            model={maySetModel ? modelName : null}
            onHeight={setBarHeight}
            onShowPart={showPart}
            onOpenChat={openChat}
            onOpenModel={() =>
              router.push({ pathname: "/agent-info/[agentId]/runtime", params: { agentId: page.agentId, serverId } })
            }
            onClose={closeBar}
          />
        ) : null}
      </View>
    </DashboardPageLinkContext>
  );
}

function HtmlPageFrame({ tabs, children }: { tabs: ReactNode; children: ReactNode }) {
  const { headerHeight } = useLargeTitleScroll();
  return (
    <View className="flex-1 bg-sheet" style={{ paddingTop: headerHeight }}>
      {tabs}
      {children}
    </View>
  );
}
