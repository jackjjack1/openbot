import {
  type DashboardPageChartPart,
  type DashboardPageDocument,
  type DashboardPageItemPart,
  type DashboardPageMarkdownPart,
  type DashboardPagePartRef,
  type DashboardPageRow,
  type DashboardPageStatPart,
  dashboardChartHeight,
  dashboardPagePanels,
  dashboardPageRows,
} from "@openbot/contracts/dashboard-page-document";
import { dashboardPageActionId } from "@openbot/contracts/ipc";
import { markdownInlinePlainText } from "@openbot/contracts/markdown-preview-text";
import { Button, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import type { Token, Tokens } from "marked";
import { type ComponentRef, createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";
import { MarkdownActionsContext } from "@/features/chat/components/chat-dashboard-links";
import { ChatMarkdown } from "@/features/chat/components/chat-markdown";
import { parseInlineChatMarkdown } from "@/features/chat/model/chat-markdown-parser";
import type { DashboardPageDraft } from "@/features/dashboard/model/dashboard-page-draft";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { DashboardChart, DashboardChartToggle } from "./dashboard-chart";

const PIN_SIZE = 24;

export type PartView = ComponentRef<typeof View>;

type DashboardPartsDraft = Pick<
  DashboardPageDraft,
  "comments" | "editing" | "placeComment" | "editComment" | "choose" | "choiceState"
>;

export interface DashboardPagePartsState {
  draft: DashboardPartsDraft;
  readOnly: boolean;
  commenting: boolean;
  highlighted: string | null;
  definitions: string;
  register: (partId: string, view: PartView | null) => void;
}

const PartsContext = createContext<DashboardPagePartsState | null>(null);

function usePartsState(): DashboardPagePartsState {
  const state = useContext(PartsContext);
  if (!state) throw new Error("The Dashboard page context is missing.");
  return state;
}

function CommentPins({ part }: { part: DashboardPagePartRef }) {
  const { t, format } = useText();
  const { draft } = usePartsState();
  const [accent, accentText] = useThemeColor(["accent", "accent-foreground"]);
  const numbered = draft.comments.filter((comment) => comment.text !== "");
  const pins = numbered.flatMap((comment, index) =>
    comment.part.id === part.id ? [{ comment, number: index + 1 }] : [],
  );
  if (pins.length === 0) return null;
  return (
    <View pointerEvents="box-none" className="absolute end-1.5 bottom-1.5 flex-row gap-1">
      {pins.map(({ comment, number }) => (
        <Pressable
          key={comment.id}
          accessibilityRole="button"
          accessibilityLabel={t("dashboard.doc.comment.edit", { part: part.label })}
          accessibilityHint={comment.text}
          disabled={comment.sentIn !== null}
          hitSlop={10}
          className="items-center justify-center rounded-full"
          style={{
            width: PIN_SIZE,
            height: PIN_SIZE,
            backgroundColor: String(accent),
            opacity: comment.sentIn === null ? 1 : 0.5,
          }}
          onPress={() => draft.editComment(comment.id)}
        >
          <Typography.Paragraph weight="semibold" style={{ ...typeScale.small, color: String(accentText) }}>
            {format.number(number)}
          </Typography.Paragraph>
        </Pressable>
      ))}
    </View>
  );
}

function PartFrame({
  part,
  className,
  children,
}: {
  part: DashboardPagePartRef;
  className: string;
  children: ReactNode;
}) {
  const { t } = useText();
  const { draft, readOnly, commenting, highlighted, register } = usePartsState();
  const [accent] = useThemeColor(["accent"]);
  const marked = highlighted === part.id || draft.editing?.part.id === part.id;
  return (
    <View
      ref={(view) => register(part.id, view)}
      className={className}
      style={{ borderWidth: 1.5, borderColor: marked ? String(accent) : "transparent" }}
    >
      {children}
      {commenting && !readOnly ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("dashboard.doc.part.select", { part: part.label })}
          className="absolute inset-0 rounded-grouped"
          style={({ pressed }) => ({ backgroundColor: String(accent), opacity: pressed ? 0.16 : 0.06 })}
          onPress={() => draft.placeComment(part)}
        />
      ) : null}
      <CommentPins part={part} />
    </View>
  );
}

function PartMarkdown({ part, raw }: { part: DashboardPagePartRef; raw: string }) {
  const { draft, readOnly, definitions } = usePartsState();
  const [foreground] = useThemeColor(["foreground"]);
  const actions = {
    disabled: readOnly,
    state: (action: string) => draft.choiceState(part, raw, action),
    choose: (action: string, label: string) => draft.choose(part, raw, action, label),
  };
  return (
    <MarkdownActionsContext value={actions}>
      <ChatMarkdown
        body={definitions ? `${raw}\n\n${definitions}` : raw}
        color={foreground}
        finished
        linkFavicons={false}
      />
    </MarkdownActionsContext>
  );
}

function StatTile({ stat }: { stat: DashboardPageStatPart }) {
  const { tile } = stat;
  const [positive, negative] = useCSSVariable(["--openbot-success-text", "--openbot-danger-text"]).map(String);
  const valueStyle = tile.tone === "bad" ? { color: negative } : undefined;
  const noteStyle = tile.tone === "good" ? { color: positive } : valueStyle;
  return (
    <PartFrame
      part={{ id: stat.id, label: tile.label, context: stat.context }}
      className="min-w-[46%] flex-1 gap-0.5 rounded-grouped bg-grouped px-4 py-3"
    >
      <Typography.Paragraph className="text-grouped-secondary" style={typeScale.caption}>
        {tile.label}
      </Typography.Paragraph>
      <Typography.Paragraph
        className="font-semibold"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={[typeScale.drawerTitle, valueStyle]}
      >
        {tile.value}
      </Typography.Paragraph>
      {tile.note ? (
        <Typography.Paragraph className="text-grouped-secondary" style={[typeScale.caption, noteStyle]}>
          {tile.note}
        </Typography.Paragraph>
      ) : null}
    </PartFrame>
  );
}

function ChartPart({ chart }: { chart: DashboardPageChartPart }) {
  const { t } = useText();
  const [showTable, setShowTable] = useState(false);
  const title = chart.title || t("dashboard.doc.chart");
  return (
    <PartFrame
      part={{ id: chart.id, label: title, context: chart.context }}
      className="gap-2 rounded-grouped bg-grouped px-4 py-3"
    >
      {chart.spec ? (
        <View className="flex-row items-center gap-2">
          <Typography.Paragraph
            className="min-w-0 flex-1 font-semibold"
            accessibilityRole="header"
            style={typeScale.rowTitle}
          >
            {title}
          </Typography.Paragraph>
          <DashboardChartToggle showTable={showTable} title={title} onToggle={() => setShowTable((shown) => !shown)} />
        </View>
      ) : null}
      <DashboardChart
        source={chart.source}
        spec={chart.spec}
        title={title}
        height={dashboardChartHeight(chart.spec)}
        showTable={showTable}
      />
    </PartFrame>
  );
}

function isLink(token: Token): token is Tokens.Link {
  return token.type === "link";
}

function itemActions(actions: string): { action: string; label: string }[] {
  const tokens = parseInlineChatMarkdown(actions).flatMap((block) => ("tokens" in block ? (block.tokens ?? []) : []));
  return tokens.filter(isLink).flatMap((token) => {
    const action = dashboardPageActionId(token.href);
    return action ? [{ action, label: markdownInlinePlainText(token.text) }] : [];
  });
}

function ItemPart({ item }: { item: DashboardPageItemPart }) {
  const { draft, readOnly } = usePartsState();
  const actions = useMemo(() => itemActions(item.actions), [item.actions]);
  return (
    <PartFrame part={item} className="gap-3 rounded-grouped bg-grouped px-4 py-3">
      <PartMarkdown part={item} raw={item.text} />
      <View className="flex-row flex-wrap gap-2">
        {actions.map(({ action, label }) => {
          const state = draft.choiceState(item, item.actions, action);
          return (
            <Button
              key={action}
              size="sm"
              variant={state === "chosen" ? "primary" : "secondary"}
              accessibilityState={{ selected: state === "chosen" }}
              isDisabled={readOnly}
              style={state === "other" ? { opacity: 0.5 } : undefined}
              onPress={() => draft.choose(item, item.actions, action, label)}
            >
              <Button.Label>{label}</Button.Label>
            </Button>
          );
        })}
      </View>
    </PartFrame>
  );
}

function MarkdownPart({ part }: { part: DashboardPageMarkdownPart }) {
  return (
    <PartFrame part={part} className="rounded-grouped px-1 py-1">
      <PartMarkdown part={part} raw={part.raw} />
    </PartFrame>
  );
}

function PageRow({ row }: { row: DashboardPageRow }) {
  if (row.kind === "charts") return row.charts.map((chart) => <ChartPart key={chart.id} chart={chart} />);
  const { part } = row;
  switch (part.kind) {
    case "stats":
      return (
        <View className="flex-row flex-wrap gap-2">
          {part.tiles.map((stat) => (
            <StatTile key={stat.id} stat={stat} />
          ))}
        </View>
      );
    case "chart":
      return <ChartPart chart={part} />;
    case "item":
      return <ItemPart item={part} />;
    case "markdown":
      return <MarkdownPart part={part} />;
  }
}

export function DashboardPageParts({
  document,
  state,
}: {
  document: DashboardPageDocument;
  state: Omit<DashboardPagePartsState, "definitions">;
}) {
  const { format } = useText();
  const intro = useMemo(() => dashboardPageRows(document.sections[0]?.parts ?? []), [document]);
  const panels = useMemo(() => dashboardPagePanels(document.sections.slice(1)), [document]);
  return (
    <PartsContext value={{ ...state, definitions: document.definitions }}>
      <View className="gap-6 px-4">
        {intro.length > 0 ? (
          <View className="gap-2">
            {intro.map((row) => (
              <PageRow key={row.id} row={row} />
            ))}
          </View>
        ) : null}
        {panels.map((panel) => (
          <View key={panel.id} className="gap-2">
            <View className="flex-row items-center gap-2 px-1">
              <Typography.Paragraph
                className="min-w-0 shrink font-semibold"
                accessibilityRole="header"
                style={typeScale.chatName}
              >
                {panel.title}
              </Typography.Paragraph>
              {panel.items > 0 ? (
                <Typography.Paragraph className="text-muted" style={typeScale.caption}>
                  {format.number(panel.items)}
                </Typography.Paragraph>
              ) : null}
            </View>
            {panel.rows.map((row) => (
              <PageRow key={row.id} row={row} />
            ))}
          </View>
        ))}
      </View>
    </PartsContext>
  );
}
