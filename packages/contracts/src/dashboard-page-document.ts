import type { TokensList } from "marked";
import {
  type ChatChartCell,
  type ChatChartSpec,
  chatChartHeading,
  chatChartSource,
  isChatChartLanguage,
  parseChatChart,
} from "./chat-chart";
import {
  type DashboardPageSummary,
  type DashboardStatTile,
  dashboardPageActionId,
  parseDashboardStats,
} from "./ipc-dashboard-pages";
import { markdownPlainText } from "./markdown-preview-text";

export interface DashboardPageBlock {
  type: string;
  raw: string;
  lang: string | undefined;
  text: string;
}

export interface DashboardPageBlocks {
  blocks: DashboardPageBlock[];
  definitions: string;
}

type PlainText = (markdown: string) => string;

export interface DashboardPageParser {
  blocks: (markdown: string) => DashboardPageBlocks;
  plainText: PlainText;
}

export type DashboardPageCharts = Map<string, ChatChartSpec | null>;
export type DashboardPageDocument = {
  sections: DashboardPageSection[];
  definitions: string;
  charts: DashboardPageCharts;
};
export type DashboardPageChartPart = {
  kind: "chart";
  id: string;
  source: string;
  spec: ChatChartSpec | null;
  title: string;
  context: string;
};
export type DashboardPageStatPart = { id: string; tile: DashboardStatTile; context: string };
export type DashboardPageMarkdownPart = {
  kind: "markdown";
  id: string;
  block: string;
  raw: string;
  context: string;
  label: string;
};
export type DashboardPageItemPart = {
  kind: "item";
  id: string;
  text: string;
  actions: string;
  context: string;
  label: string;
};
export type DashboardPagePart =
  | { kind: "stats"; id: string; tiles: DashboardPageStatPart[] }
  | DashboardPageChartPart
  | DashboardPageMarkdownPart
  | DashboardPageItemPart;
export type DashboardPageRow =
  | { kind: "charts"; id: string; charts: DashboardPageChartPart[] }
  | { kind: "part"; id: string; part: DashboardPagePart };
export type DashboardPageSection = { id: string; title: string; parts: DashboardPagePart[] };
export type DashboardPagePanel = { id: string; title: string; rows: DashboardPageRow[]; items: number; wide: boolean };
export type DashboardPagePartRef = { id: string; label: string; context: string };

function linkDefinitionLines(links: TokensList["links"]): string {
  return Object.entries(links)
    .map(([label, link]) => {
      const title = link.title ? ` "${link.title.replaceAll('"', "&quot;")}"` : "";
      return `[${label}]: <${link.href ?? ""}>${title}`;
    })
    .join("\n");
}

export function dashboardPageBlocks(tokens: TokensList): DashboardPageBlocks {
  const blocks = tokens.flatMap((token): DashboardPageBlock[] => {
    if (token.type === "space" || token.type === "def") return [];
    const lang = token.type === "code" && typeof token.lang === "string" ? token.lang.trim() : undefined;
    const text = "text" in token && typeof token.text === "string" ? token.text : token.raw;
    return [{ type: token.type, raw: token.raw.trim(), lang, text }];
  });
  return { blocks, definitions: linkDefinitionLines(tokens.links) };
}

const STATS_LANGUAGE = "stats";
const LABEL_LENGTH = 60;
const TRAILING_ACTIONS = /(?:\s*\[[^\]\n]+\]\(action:[^)\s]+(?:\s+"[^"\n]*")?\))+\s*$/u;
const SUBHEADING = /^#{3,}/u;
const LIST_ITEM = /^(?:[-*+]|\d+[.)])\s+/u;

function shortLabel(text: string): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > LABEL_LENGTH ? `${flat.slice(0, LABEL_LENGTH - 1)}…` : flat;
}

function inSection(heading: string | undefined, raw: string): string {
  return heading ? `${heading}\n\n${raw}` : raw;
}

function statParts(id: string, source: string, heading: string | undefined): DashboardPageStatPart[] {
  return parseDashboardStats(source).map((tile, index) => ({
    id: `${id}-${index}`,
    tile,
    context: inSection(heading, [tile.value, tile.label, tile.note].filter(Boolean).join(" | ")),
  }));
}

function trailingActions(raw: string): { text: string; actions: string } | null {
  const match = TRAILING_ACTIONS.exec(raw);
  if (!match) return null;
  return { text: raw.slice(0, match.index).trim(), actions: match[0].trim() };
}

function itemPart(
  id: string,
  text: string,
  actions: string,
  heading: string | undefined,
  plainText: PlainText,
): DashboardPageItemPart {
  const raw = `${text} ${actions}`;
  return {
    kind: "item",
    id,
    text,
    actions,
    context: inSection(heading, raw),
    label: shortLabel(plainText(text)),
  };
}

function listItems(
  id: string,
  raw: string,
  heading: string | undefined,
  plainText: PlainText,
): DashboardPageItemPart[] | null {
  const lines = raw.split("\n");
  const items = lines.map((line, index) => {
    if (!LIST_ITEM.test(line)) return null;
    const split = trailingActions(line.replace(LIST_ITEM, ""));
    return split && split.text !== ""
      ? itemPart(`${id}-${index}`, split.text, split.actions, heading, plainText)
      : null;
  });
  return items.every((item) => item !== null) ? items : null;
}

function markdownPart(id: string, block: string, raw: string, heading: string | undefined): DashboardPageMarkdownPart {
  return {
    kind: "markdown",
    id,
    block,
    raw,
    context: inSection(heading, raw),
    label: shortLabel(markdownPlainText(raw)),
  };
}

function withActions(
  parts: DashboardPagePart[],
  id: string,
  raw: string,
  heading: string | undefined,
  plainText: PlainText,
): void {
  const split = trailingActions(raw);
  const last = parts.at(-1);
  if (split && split.text !== "") {
    parts.push(itemPart(id, split.text, split.actions, heading, plainText));
    return;
  }
  if (split && last?.kind === "markdown" && last.block === "paragraph") {
    parts[parts.length - 1] = itemPart(last.id, last.raw, split.actions, heading, plainText);
    return;
  }
  parts.push(markdownPart(id, "paragraph", raw, heading));
}

export function dashboardPageSections(
  markdown: string,
  previousCharts: DashboardPageCharts,
  parser: DashboardPageParser,
): DashboardPageDocument {
  const { blocks, definitions } = parser.blocks(markdown);
  const charts: DashboardPageCharts = new Map();
  const sections: DashboardPageSection[] = [{ id: "intro", title: "", parts: [] }];
  let heading: string | undefined;
  blocks.forEach((block, index) => {
    const id = `part-${index}`;
    if (block.type === "heading" && !SUBHEADING.test(block.raw)) {
      heading = block.raw;
      sections.push({ id, title: parser.plainText(block.text), parts: [] });
      return;
    }
    const parts = sections[sections.length - 1]?.parts ?? [];
    if (block.type === "code" && block.lang === STATS_LANGUAGE) {
      parts.push({ kind: "stats", id, tiles: statParts(id, block.text, heading) });
      return;
    }
    if (block.type === "code" && isChatChartLanguage(block.lang)) {
      const key = `${block.lang}\n${block.text}`;
      const spec = charts.get(key) ?? previousCharts.get(key) ?? parseChatChart(block.text, block.lang);
      charts.set(key, spec);
      const title = spec ? chatChartHeading(spec) : "";
      parts.push({
        kind: "chart",
        id,
        source: chatChartSource(block.text, block.lang),
        spec,
        title,
        context: inSection(heading, block.raw),
      });
      return;
    }
    if (block.type === "paragraph") {
      withActions(parts, id, block.raw, heading, parser.plainText);
      return;
    }
    const items = block.type === "list" ? listItems(id, block.raw, heading, parser.plainText) : null;
    if (items) parts.push(...items);
    else parts.push(markdownPart(id, block.type, block.raw, heading));
  });
  return { sections, definitions, charts };
}

export function dashboardPageRows(parts: readonly DashboardPagePart[]): DashboardPageRow[] {
  const rows: DashboardPageRow[] = [];
  for (const part of parts) {
    const last = rows.at(-1);
    if (part.kind === "chart" && last?.kind === "charts" && last.charts.length < 2) {
      last.charts.push(part);
      continue;
    }
    rows.push(
      part.kind === "chart" ? { kind: "charts", id: part.id, charts: [part] } : { kind: "part", id: part.id, part },
    );
  }
  return rows;
}

function needsFullWidth(parts: readonly DashboardPagePart[]): boolean {
  const charts = parts.filter((part) => part.kind === "chart").length;
  return (
    charts > 1 || parts.some((part) => part.kind === "stats" || (part.kind === "markdown" && part.block === "table"))
  );
}

export function dashboardPagePanels(sections: readonly DashboardPageSection[]): DashboardPagePanel[] {
  const panels = sections.map(
    (section): DashboardPagePanel => ({
      id: section.id,
      title: section.title,
      rows: dashboardPageRows(section.parts),
      items: section.parts.filter((part) => part.kind === "item").length,
      wide: needsFullWidth(section.parts),
    }),
  );
  let open: DashboardPagePanel | null = null;
  for (const panel of panels) {
    if (panel.wide) {
      if (open) open.wide = true;
      open = null;
    } else {
      open = open ? null : panel;
    }
  }
  if (open) open.wide = true;
  return panels;
}

export function dashboardPageActionGroup(partId: string, raw: string, action: string): string {
  const line = raw
    .split("\n")
    .findIndex((text) =>
      Array.from(text.matchAll(/\]\(\s*<?(action:[^\s)>]+)/gu)).some(
        ([, href]) => dashboardPageActionId(href ?? "") === action,
      ),
    );
  return `${partId}:${Math.max(line, 0)}`;
}

export type DashboardPageNote = { partId: string; block: string; note: string };

export function dashboardPageNoteGroups(
  notes: readonly DashboardPageNote[],
  sections: readonly DashboardPageSection[],
): { block: string; notes: string[] }[] {
  const groups = new Map<string, { partId: string; block: string; notes: string[] }>();
  for (const { partId, block, note } of notes) {
    const key = `${partId}\n${block}`;
    const group = groups.get(key);
    if (group) group.notes.push(note);
    else groups.set(key, { partId, block, notes: [note] });
  }
  const order = new Map(
    sections
      .flatMap((section) => section.parts)
      .flatMap((part) => (part.kind === "stats" ? part.tiles.map((tile) => tile.id) : [part.id]))
      .map((id, index) => [id, index]),
  );
  const rank = (partId: string) => order.get(partId) ?? order.size;
  return [...groups.values()].sort((first, second) => rank(first.partId) - rank(second.partId));
}

const BASE_HEIGHT = 240;
const MAX_HEIGHT = 960;
const SANKEY_NODE_HEIGHT = 44;
const SANKEY_MARGINS = 40;

type FlowNode = { depth: number; sources: FlowNode[]; targets: FlowNode[] };

export function dashboardChartHeight(spec: ChatChartSpec | null): number {
  if (spec?.type !== "sankey") return BASE_HEIGHT;
  const needed = SANKEY_MARGINS + largestSankeyColumn(spec) * SANKEY_NODE_HEIGHT;
  return Math.min(MAX_HEIGHT, Math.max(BASE_HEIGHT, needed));
}

function nodeName(cell: ChatChartCell | undefined): string {
  return cell === null || cell === undefined ? "" : String(cell);
}

function largestSankeyColumn(spec: ChatChartSpec): number {
  const nodes = new Map<string, FlowNode>();
  const nodeFor = (cell: ChatChartCell | undefined) => {
    const name = nodeName(cell);
    const known = nodes.get(name);
    if (known) return known;
    const created: FlowNode = { depth: 0, sources: [], targets: [] };
    nodes.set(name, created);
    return created;
  };
  for (const row of spec.rows) {
    const source = nodeFor(row[0]);
    const target = nodeFor(row[1]);
    const value = row[2];
    if (source === target || typeof value !== "number" || value <= 0) continue;
    source.targets.push(target);
    target.sources.push(source);
  }
  let current = new Set(nodes.values());
  for (let depth = 0; current.size > 0; depth++) {
    if (depth > nodes.size) return 1;
    const next = new Set<FlowNode>();
    for (const node of current) {
      node.depth = depth;
      for (const target of node.targets) next.add(target);
    }
    current = next;
  }
  const columns = new Map<number, number>();
  for (const node of nodes.values()) {
    const column = sankeyColumn(node);
    columns.set(column, (columns.get(column) ?? 0) + 1);
  }
  return Math.max(1, ...columns.values());
}

function sankeyColumn(node: FlowNode): number {
  if (node.sources.length > 0) return node.depth;
  if (node.targets.length > 0) return Math.min(...node.targets.map((target) => target.depth)) - 1;
  return 0;
}

export const DASHBOARD_CARDS_VIEW = ":cards";

export function activeDashboardPageId(
  pages: readonly DashboardPageSummary[],
  hasCards: boolean,
  selected: string | null,
  mainPageId: string | null = null,
): string | null {
  const known = (pageId: string | null) => pageId !== null && pages.some((page) => page.id === pageId);
  if (known(selected)) return selected;
  if (selected === DASHBOARD_CARDS_VIEW && hasCards) return null;
  if (known(mainPageId)) return mainPageId;
  if (hasCards || pages.length === 0) return null;
  return pages[0]?.id ?? null;
}
