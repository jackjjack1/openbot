import type { ChatChartCell, ChatChartSpec } from "@openbot/contracts/chat-chart";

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
