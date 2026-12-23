import { Box, Column, Image, LinearProgressIndicator, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import {
  background,
  cornerRadius,
  fillMaxHeight,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  paddingAll,
  size,
  width,
} from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import type { ReactElement } from "react";
import type { DesignArt, DesignAxis, DesignNode, DesignPaint, DesignStack } from "./model/custom-widget-design";
import type { CustomWidgetProps } from "./model/custom-widget-props";
import { WIDGET_NAMES } from "./widget-kit.types";

type CustomWidgetChoice = { widget?: string };

function customWidgetLayout(
  props: CustomWidgetProps,
  environment: WidgetEnvironment<CustomWidgetChoice>,
): ReactElement {
  "widget";
  const dark = environment.colorScheme === "dark";
  const widthDp = environment.widgetSize?.width ?? 130;
  const heightDp = environment.widgetSize?.height ?? 220;
  const edge = 16;
  const innerWidth = Math.max(60, widthDp - edge * 2);
  const short = heightDp < 150;
  const tall = heightDp >= 300;
  const narrow = widthDp < 180;
  const neutral = dark ? "#1C1C1E" : "#FCFCFC";
  const primary = dark ? "#FFFFFF" : "#141414";
  const secondary = dark ? "#D0D0D6" : "#4A4A52";
  const open = (url: string) => ({ $type: "widgetURL", url });
  const mix = (color: string, base: string, share: number) => {
    const channels = (hex: string) => {
      const digits = /^#?([0-9a-f]{6})/i.exec(hex)?.[1] ?? "808080";
      return [0, 2, 4].map((index) => Number.parseInt(digits.slice(index, index + 2), 16));
    };
    const under = channels(base);
    return `#${channels(color)
      .map((value, index) =>
        Math.round(value * share + (under[index] ?? 0) * (1 - share))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  };
  const text = (
    value: string,
    sizeSp: number,
    color: string,
    lines = 1,
    bold = false,
    modifiers: ReturnType<typeof width>[] = [],
  ) => (
    <Text
      color={color}
      maxLines={lines}
      style={{ fontSize: sizeSp, fontWeight: bold ? "bold" : "normal" }}
      modifiers={modifiers}
    >
      {value}
    </Text>
  );
  const gap = (dp: number) => <Spacer modifiers={[height(dp), width(dp)]} />;
  const root = (url: string, fill: string, top: (ReactElement | null)[], bottom: (ReactElement | null)[]) => (
    <Box contentAlignment="topStart" modifiers={[fillMaxSize(), background(fill), cornerRadius(24), open(url)]}>
      <Column key="top" modifiers={[fillMaxSize(), paddingAll(edge)]}>
        {top}
      </Column>
      <Column key="bottom" verticalAlignment="bottom" modifiers={[fillMaxSize(), paddingAll(edge)]}>
        {bottom}
      </Column>
    </Box>
  );
  const notice = (url: string, title: string, detail: string) =>
    root(url, neutral, [text(title, 15, primary, 3, true), gap(6), short ? null : text(detail, 13, secondary, 4)], []);

  if (!props?.kind) return root("openbot://widget", neutral, [], []);
  if (props.notice) return notice(props.homeUrl, props.notice.title, props.notice.detail);
  if (props.preview) return root(props.homeUrl, dark ? "#3C364E" : "#EAE6F7", [], []);
  const choice = environment.configuration?.widget;
  const own = choice === "newest" ? props.newest : choice;
  const card =
    props.widgets.find((widget) => widget.key === own) ?? props.widgets.find((widget) => widget.key === props.chosen);
  if (!card) return notice(props.settingsUrl, props.empty.title, props.empty.detail);

  if (card.design) {
    const design = card.design;
    const tree =
      design.families[widthDp < 250 ? "small" : heightDp < 250 ? "medium" : heightDp < 450 ? "large" : "extraLarge"];
    type Modifier = ReturnType<typeof width>;
    type Slot = {
      w: number;
      h: number;
      fillsWidth: boolean;
      fillsHeight: boolean;
      parentHeightIsSet: boolean;
      narrowed: boolean;
    };
    type Placed = { node: DesignNode; slot: Slot };
    const colorsOf = (paint: DesignPaint) => (dark ? paint.dark : paint.light);
    const colorOf = (paint: DesignPaint) => {
      const colors = colorsOf(paint);
      const first = colors[0] ?? primary;
      return colors.length > 1 ? mix(first, colors[colors.length - 1] ?? first, 0.5) : first;
    };
    const artOf = (art: DesignArt) => props.dir + (dark ? art.dark : art.light);
    const weightOf = (weight: string) => (weight === "regular" ? "400" : weight === "medium" ? "500" : "700");
    const alignOf = (align: string) => (align === "center" ? "center" : align === "end" ? "end" : "start");
    const share = (total: number, taken: number, count: number) =>
      count > 0 ? Math.max(0, Math.floor((total - taken) / count)) : 0;
    const gapsOf = (node: DesignStack) => node.spacing * Math.max(0, node.children.length - 1);
    const narrowest = (node: DesignNode): number => {
      if (node.type === "text" || node.type === "date") return 0;
      if (node.type !== "stack") return node.flexH ? 0 : node.w;
      const widths = node.children.map(narrowest);
      const content =
        node.axis === "h" ? widths.reduce((sum, value) => sum + value, gapsOf(node)) : Math.max(0, ...widths);
      return content + node.padding * 2;
    };
    const widthsOf = (node: DesignStack, w: number): number[] => {
      const innerW = Math.max(0, w - node.padding * 2);
      if (node.axis !== "h") return node.children.map((child) => (child.flexH ? innerW : Math.min(child.w, innerW)));
      const fixedW = node.children.reduce((sum, child) => sum + (child.flexH ? 0 : child.w), gapsOf(node));
      const shareW = share(innerW, fixedW, node.children.filter((child) => child.flexH).length);
      const least = node.children.map((child) => (child.flexH ? 0 : narrowest(child)));
      const widthsUpTo = (limit: number) =>
        node.children.map((child, index) =>
          child.flexH ? shareW : Math.max(least[index] ?? 0, Math.min(child.w, limit)),
        );
      if (fixedW <= innerW) return widthsUpTo(innerW);
      let limit = 0;
      for (let step = innerW / 2; step >= 0.5; step /= 2) {
        const total = widthsUpTo(limit + step).reduce((sum, value) => sum + value, gapsOf(node));
        if (total <= innerW) limit += step;
      }
      return widthsUpTo(Math.floor(limit));
    };
    const naturalHeight = (node: DesignNode, w: number): number => {
      if (node.type === "spacer") return node.axis === "v" ? node.size : 0;
      if (node.type === "text") {
        const needed = Math.max(1, Math.ceil(node.w / Math.max(1, w)));
        return node.line * (node.lines > 0 ? Math.min(needed, node.lines) : needed);
      }
      if (node.type !== "stack") return node.flexV ? 0 : node.h;
      const widths = widthsOf(node, w);
      const heights = node.children.map((child, index) => naturalHeight(child, widths[index] ?? 0));
      const content =
        node.axis === "v" ? heights.reduce((sum, value) => sum + value, gapsOf(node)) : Math.max(0, ...heights);
      return content + node.padding * 2;
    };
    const stretches = (node: DesignNode, slot: Slot) =>
      node.type !== "stack" ||
      (naturalHeight(node, slot.w) < slot.h &&
        node.axis === "v" &&
        node.children.some((child) => child.type === "spacer"));
    const heightIsSet = (node: DesignNode, slot: Slot) =>
      node.flexV && (slot.fillsHeight || slot.parentHeightIsSet || stretches(node, slot));
    const flex = (node: DesignNode, slot: Slot): Modifier[] => [
      ...(node.flexH || slot.narrowed ? [slot.fillsWidth ? fillMaxWidth() : width(Math.max(1, slot.w))] : []),
      ...(heightIsSet(node, slot) ? [slot.fillsHeight ? fillMaxHeight() : height(Math.max(1, slot.h))] : []),
    ];
    const slotsOf = (node: DesignStack, slot: Slot, split: boolean): Slot[] => {
      const innerH = Math.max(0, slot.h - node.padding * 2);
      const widths = widthsOf(node, slot.w);
      const heights = node.children.map((child, index) => (child.flexV ? 0 : naturalHeight(child, widths[index] ?? 0)));
      const fixedH = heights.reduce((sum, value) => sum + value, gapsOf(node));
      const shareH =
        node.axis === "v" ? share(innerH, fixedH, node.children.filter((child) => child.flexV).length) : innerH;
      const parentHeightIsSet = heightIsSet(node, slot);
      return node.children.map((child, index) => {
        const takesRest = !split && index === node.children.length - 1;
        const w = widths[index] ?? 0;
        return {
          w,
          h: child.flexV ? shareH : Math.min(heights[index] ?? 0, innerH),
          fillsWidth: node.axis === "h" ? takesRest : node.flexH,
          fillsHeight: parentHeightIsSet && (node.axis !== "v" || takesRest),
          parentHeightIsSet,
          narrowed: node.axis === "h" && !child.flexH && w < child.w,
        };
      });
    };
    const fixed = (widthValue: number | null, heightValue: number | null): Modifier[] => [
      ...(typeof widthValue === "number" ? [width(widthValue)] : []),
      ...(typeof heightValue === "number" ? [height(heightValue)] : []),
    ];
    const gapped = (items: ReactElement[], gap: number, axis: DesignAxis, key: string) =>
      gap <= 0
        ? items
        : items.flatMap((item, index) =>
            index === 0
              ? [item]
              : [
                  <Spacer
                    key={`${key}.gap.${String(item.key)}`}
                    modifiers={[axis === "h" ? width(gap) : height(gap)]}
                  />,
                  item,
                ],
          );
    const glanceChildLimit = 10;
    const grouped = (
      items: ReactElement[],
      key: string,
      group: (part: ReactElement[], partKey: string) => ReactElement,
    ): ReactElement[] =>
      items.length <= glanceChildLimit
        ? items
        : Array.from({ length: Math.ceil(items.length / glanceChildLimit) }, (_, index) =>
            group(items.slice(index * glanceChildLimit, (index + 1) * glanceChildLimit), `${key}.group.${index}`),
          );
    const stackBody = (node: DesignStack, slot: Slot, outer: Modifier[]): ReactElement => {
      const split =
        node.fill &&
        (node.axis === "h" || heightIsSet(node, slot)) &&
        node.children.some((child) => child.type === "spacer");
      const slots = slotsOf(node, slot, split);
      const placed = node.children.flatMap((child, index): Placed[] => {
        const childSlot = slots[index];
        return childSlot ? [{ node: child, slot: childSlot }] : [];
      });
      if (node.axis === "z") {
        const layerAlign = node.align === "start" ? "topStart" : node.align === "end" ? "bottomEnd" : "center";
        return (
          <Box key={node.key} contentAlignment={layerAlign} modifiers={outer}>
            {grouped(
              placed.map((child) => draw(child.node, child.slot)),
              node.key,
              (part, partKey) => (
                <Box key={partKey} contentAlignment={layerAlign}>
                  {part}
                </Box>
              ),
            )}
          </Box>
        );
      }
      const rowAlign = node.align === "start" ? "top" : node.align === "end" ? "bottom" : "center";
      const segments: Placed[][] = [[]];
      for (const child of placed) {
        if (child.node.type === "spacer" && split) segments.push([]);
        else segments[segments.length - 1]?.push(child);
      }
      const drawn = (items: Placed[], key: string) =>
        grouped(
          gapped(
            items.map((item) => draw(item.node, item.slot)),
            node.spacing,
            node.axis,
            key,
          ),
          key,
          (part, partKey) =>
            node.axis === "v" ? (
              <Column key={partKey} horizontalAlignment={alignOf(node.align)}>
                {part}
              </Column>
            ) : (
              <Row key={partKey} verticalAlignment={rowAlign}>
                {part}
              </Row>
            ),
        );
      if (segments.length === 1) {
        return node.axis === "v" ? (
          <Column key={node.key} horizontalAlignment={alignOf(node.align)} verticalAlignment="top" modifiers={outer}>
            {drawn(placed, node.key)}
          </Column>
        ) : (
          <Row key={node.key} verticalAlignment={rowAlign} horizontalAlignment="start" modifiers={outer}>
            {drawn(placed, node.key)}
          </Row>
        );
      }
      const first = segments[0] ?? [];
      const last = segments[segments.length - 1] ?? [];
      const middle = segments.slice(1, -1).flat();
      const parts = [
        { place: "start", items: first },
        ...(segments.length > 2 ? [{ place: "center", items: middle }] : []),
        { place: "end", items: last },
      ].filter((part) => part.items.length > 0);
      return (
        <Box
          key={node.key}
          contentAlignment={
            node.axis === "v"
              ? node.align === "center"
                ? "topCenter"
                : node.align === "end"
                  ? "topEnd"
                  : "topStart"
              : node.align === "start"
                ? "topStart"
                : node.align === "end"
                  ? "bottomStart"
                  : "centerStart"
          }
          modifiers={outer}
        >
          {parts.map((part) =>
            node.axis === "v" ? (
              <Column
                key={`${node.key}.${part.place}`}
                horizontalAlignment={alignOf(node.align)}
                verticalAlignment={part.place === "start" ? "top" : part.place === "end" ? "bottom" : "center"}
                modifiers={[fillMaxHeight()]}
              >
                {drawn(part.items, `${node.key}.${part.place}`)}
              </Column>
            ) : (
              <Row
                key={`${node.key}.${part.place}`}
                verticalAlignment={rowAlign}
                horizontalAlignment={part.place === "start" ? "start" : part.place === "end" ? "end" : "center"}
                modifiers={[fillMaxWidth()]}
              >
                {drawn(part.items, `${node.key}.${part.place}`)}
              </Row>
            ),
          )}
        </Box>
      );
    };
    const draw = (node: DesignNode, slot: Slot): ReactElement => {
      switch (node.type) {
        case "stack": {
          const sizing = flex(node, slot);
          const inset = node.padding > 0 ? [paddingAll(node.padding)] : [];
          const round = node.radius > 0 ? [cornerRadius(node.radius)] : [];
          const growsWithContent = node.background !== null && node.flexV && !heightIsSet(node, slot);
          if (!node.art && !growsWithContent)
            return stackBody(node, slot, [
              ...sizing,
              ...(node.background ? [background(colorOf(node.background))] : []),
              ...round,
              ...inset,
            ]);
          const across = node.flexH || slot.narrowed ? [fillMaxWidth()] : [];
          const down = heightIsSet(node, slot) ? [fillMaxHeight()] : [];
          return (
            <Box
              key={node.key}
              contentAlignment={
                node.axis === "v" || node.align === "start"
                  ? "topStart"
                  : node.align === "end"
                    ? "bottomStart"
                    : "centerStart"
              }
              modifiers={[...sizing, ...(node.background ? [background(colorOf(node.background))] : []), ...round]}
            >
              {node.art ? (
                <Image
                  key="art"
                  source={{ uri: artOf(node.art) }}
                  contentScale="fillBounds"
                  modifiers={[
                    ...(across.length > 0 ? across : [width(Math.max(1, slot.w))]),
                    ...(down.length > 0 ? down : [height(Math.max(1, slot.h))]),
                  ]}
                />
              ) : (
                <Spacer key="art" modifiers={[height(Math.max(1, slot.h))]} />
              )}
              {stackBody(node, slot, [...across, ...down, ...inset])}
            </Box>
          );
        }
        case "text":
        case "date":
          return (
            <Text
              key={node.key}
              color={colorOf(node.color)}
              maxLines={node.type === "text" && node.lines > 0 ? node.lines : node.type === "date" ? 1 : undefined}
              style={{
                fontSize: node.size,
                fontWeight: weightOf(node.weight),
                textAlign: node.type === "text" && node.align ? alignOf(node.align) : undefined,
              }}
              modifiers={flex(node, slot)}
            >
              {node.type === "date" ? node.still : node.text}
            </Text>
          );
        case "icon":
          return node.art ? (
            <Image
              key={node.key}
              source={{ uri: artOf(node.art) }}
              contentScale="fit"
              modifiers={[size(node.size, node.size), ...(node.url ? [open(node.url)] : [])]}
            />
          ) : (
            <Spacer key={node.key} modifiers={[size(node.size, node.size)]} />
          );
        case "picture": {
          const modifiers = [
            ...fixed(node.width, node.height),
            ...flex(node, slot),
            ...(node.radius > 0 ? [cornerRadius(node.radius)] : []),
          ];
          return node.file ? (
            <Image
              key={node.key}
              source={{ uri: props.dir + node.file }}
              contentScale={node.fit === "fill" ? "crop" : "fit"}
              modifiers={modifiers}
            />
          ) : (
            <Box key={node.key} modifiers={[...modifiers, background(colorOf(node.placeholder))]}>
              {null}
            </Box>
          );
        }
        case "shape": {
          const modifiers = [...fixed(node.width, node.height), ...flex(node, slot)];
          return node.art ? (
            <Image key={node.key} source={{ uri: artOf(node.art) }} contentScale="fillBounds" modifiers={modifiers} />
          ) : (
            <Box
              key={node.key}
              modifiers={[
                ...modifiers,
                background(colorOf(node.paint)),
                ...(node.radius > 0 ? [cornerRadius(node.radius)] : []),
              ]}
            >
              {null}
            </Box>
          );
        }
        case "chart": {
          const count = Math.max(1, node.labels.length);
          const cell = Math.max(1, Math.floor(slot.w / count));
          const labelAlign = (index: number) =>
            node.kind === "bar" || (index > 0 && index < count - 1) ? "center" : index === 0 ? "start" : "end";
          return (
            <Column key={node.key} modifiers={flex(node, slot)}>
              {node.art ? (
                <Image
                  key="plot"
                  source={{ uri: artOf(node.art) }}
                  contentScale="fillBounds"
                  modifiers={[fillMaxWidth(), height(node.height)]}
                />
              ) : (
                <Spacer key="plot" modifiers={[height(node.height)]} />
              )}
              {node.labels.length > 0 ? (
                <Row key="labels" modifiers={[fillMaxWidth(), padding(0, 4, 0, 0)]}>
                  {grouped(
                    node.labels.map((label, index) => (
                      <Text
                        key={label.key}
                        color={colorOf(node.color)}
                        maxLines={1}
                        style={{ fontSize: 11, textAlign: labelAlign(index) }}
                        modifiers={[width(cell)]}
                      >
                        {label.value}
                      </Text>
                    )),
                    `${node.key}.labels`,
                    (part, partKey) => (
                      <Row key={partKey}>{part}</Row>
                    ),
                  )}
                </Row>
              ) : null}
            </Column>
          );
        }
        case "progress": {
          const caption = node.label ? (
            <Text
              key="label"
              color={colorOf(node.color)}
              maxLines={1}
              style={{ fontSize: 12, fontWeight: "700", textAlign: "center" }}
            >
              {node.label}
            </Text>
          ) : null;
          if (node.shape === "bar")
            return (
              <Column key={node.key} modifiers={flex(node, slot)}>
                {caption}
                {caption ? <Spacer key="gap" modifiers={[height(4)]} /> : null}
                <LinearProgressIndicator
                  key="bar"
                  progress={node.share}
                  color={colorOf(node.color)}
                  trackColor={colorOf(node.track)}
                  modifiers={[fillMaxWidth(), height(6)]}
                />
              </Column>
            );
          return (
            <Box key={node.key} contentAlignment="center" modifiers={[size(node.size, node.size)]}>
              {node.art ? (
                <Image
                  key="ring"
                  source={{ uri: artOf(node.art) }}
                  contentScale="fit"
                  modifiers={[size(node.size, node.size)]}
                />
              ) : null}
              {caption}
            </Box>
          );
        }
        case "spacer":
          return <Spacer key={node.key} modifiers={[node.axis === "h" ? width(node.size) : height(node.size)]} />;
      }
    };
    const backdrop = tree.art ? artOf(tree.art) : design.picture && design.dim <= 0 ? props.dir + design.picture : "";
    const seeThrough = dark ? design.seeThrough?.dark : design.seeThrough?.light;
    return (
      <Box
        contentAlignment="topStart"
        modifiers={[
          fillMaxSize(),
          background(seeThrough ?? colorOf(design.background)),
          cornerRadius(24),
          open(card.url),
        ]}
      >
        {backdrop ? (
          <Image key="backdrop" source={{ uri: backdrop }} contentScale="crop" modifiers={[fillMaxSize()]} />
        ) : null}
        <Box key="content" modifiers={[fillMaxSize(), paddingAll(edge)]}>
          {draw(tree.root, {
            w: innerWidth,
            h: Math.max(1, heightDp - edge * 2),
            fillsWidth: true,
            fillsHeight: true,
            parentHeightIsSet: true,
            narrowed: false,
          })}
        </Box>
      </Box>
    );
  }

  const ink = dark ? card.inkDark : card.ink;
  const fill = dark ? card.fillDark : card.fill;
  const soft = mix(ink, fill, 0.45);
  const track = mix(ink, fill, 0.2);
  const name = text(card.name, 14, primary, 1, true);
  const updated = text(card.updated, 12, secondary);
  const big = (value: string, sizeSp: number) => text(value, sizeSp, ink, 1, true);

  if (card.layout === "number") {
    const trend = card.bars.length > 0 && !short;
    const labels = trend && !narrow && card.bars.some((bar) => bar.label);
    const area = tall ? 96 : narrow ? 30 : 44;
    const count = Math.max(1, card.bars.length);
    const column = Math.floor(innerWidth / count);
    const barWidth = Math.max(6, Math.min(22, column - 6));
    const bars = trend ? (
      <Row key="bars" verticalAlignment="bottom" modifiers={[fillMaxWidth()]}>
        {card.bars.map((bar, index) => (
          <Column key={bar.key} horizontalAlignment="center" modifiers={[width(column)]}>
            <Column verticalAlignment="bottom" horizontalAlignment="center" modifiers={[width(column), height(area)]}>
              <Box
                modifiers={[
                  size(barWidth, Math.max(3, Math.round(bar.share * area))),
                  background(index === card.bars.length - 1 ? ink : soft),
                  cornerRadius(3),
                ]}
              >
                {null}
              </Box>
            </Column>
            {labels ? text(bar.label, 12, secondary) : null}
          </Column>
        ))}
      </Row>
    ) : null;
    const showCaption = Boolean(card.caption) && (!trend || tall) && !short;
    return root(
      card.url,
      fill,
      [name, big(card.value, narrow ? 30 : 36), showCaption ? text(card.caption, 13, secondary, 2) : null],
      [bars, bars ? gap(8) : null, updated],
    );
  }

  if (card.layout === "progress") {
    return root(
      card.url,
      fill,
      [
        name,
        gap(2),
        big(card.percent, narrow ? 28 : 34),
        text(card.progress, 13, secondary),
        gap(10),
        <LinearProgressIndicator
          key="bar"
          progress={card.share}
          color={ink}
          trackColor={track}
          modifiers={[fillMaxWidth(), height(8)]}
        />,
        card.caption && !short ? gap(8) : null,
        card.caption && !short ? text(card.caption, 13, secondary, tall ? 4 : 2) : null,
      ],
      [updated],
    );
  }

  if (card.layout === "list") {
    const rows = card.rows.slice(0, short ? 2 : 4);
    const labelWidth = Math.floor(innerWidth * 0.6);
    return root(
      card.url,
      fill,
      [
        name,
        gap(8),
        ...rows.map((item) => (
          <Row key={item.key} verticalAlignment="center" modifiers={[fillMaxWidth(), padding(0, 0, 0, tall ? 12 : 6)]}>
            {text(item.label, 13, secondary, 1, false, [width(labelWidth)])}
            <Row horizontalAlignment="end" modifiers={[width(innerWidth - labelWidth)]}>
              {text(item.value, 14, ink, 1, true)}
            </Row>
          </Row>
        )),
      ],
      short ? [] : [updated],
    );
  }

  const lines = Math.max(2, Math.floor((heightDp - edge * 2 - 44) / 20));
  return root(card.url, fill, [name, gap(6), text(card.text, tall ? 16 : 14, primary, lines)], short ? [] : [updated]);
}

const PREVIEW_PROPS: CustomWidgetProps = {
  kind: "customWidget",
  status: "ready",
  preview: true,
  dir: "",
  homeUrl: "openbot://widget",
  settingsUrl: "openbot://widget/custom-widgets",
  updatedLabel: "",
  empty: { title: "", detail: "" },
  gone: { title: "", detail: "" },
  newest: "",
  chosen: "",
  widgets: [],
};

export const customWidget = createWidget<CustomWidgetProps, CustomWidgetChoice>(
  WIDGET_NAMES.customWidget,
  customWidgetLayout,
  PREVIEW_PROPS,
);
