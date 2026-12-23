export interface DrawingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const SHEET_NAMES = [
  "window",
  "rail",
  "sidebar",
  "chat",
  "agent",
  "asked",
  "answer",
  "composer",
  "card",
] as const;

export const MARK_NAMES = ["line", "icon", "avatar"] as const;

export type SheetName = (typeof SHEET_NAMES)[number];
export type MarkName = (typeof MARK_NAMES)[number];

export interface DrawingMark {
  name: MarkName;
  box: DrawingBox;
  tint?: number | undefined;
  picture?: string | undefined;
  corner?: string | undefined;
}

export interface DrawingSheet {
  name: SheetName;
  box: DrawingBox;
  height: number;
  corner: string;
  above?: number | undefined;
  marks: DrawingMark[];
}

export interface WindowDrawing {
  width: number;
  height: number;
  sheets: DrawingSheet[];
}

export interface FoundMark extends DrawingMark {
  source?: Element | undefined;
  bare?: DrawingBox | undefined;
}

export interface FoundSheet extends DrawingSheet {
  marks: FoundMark[];
}

export interface FoundWindow extends WindowDrawing {
  left: number;
  top: number;
  sheets: FoundSheet[];
}

export interface AppWindowView {
  drawing: WindowDrawing | null;
  shows: (name: SheetName) => boolean;
  showsPage: () => boolean;
  read: (most: (name: SheetName) => number) => FoundWindow | undefined;
  drawPictures: (found: FoundWindow) => Promise<void>;
}

const SIDEBAR = 2;
const CHAT = 3;

function box(x: number, y: number, width: number, height: number): DrawingBox {
  return { x, y, width, height };
}

function line(x: number, y: number, width: number): DrawingMark {
  return { name: "line", box: box(x, y, width, 8) };
}

function icon(x: number, y: number, size = 18): DrawingMark {
  return { name: "icon", box: box(x, y, size, size) };
}

function agent(tint: number, nameWidth: number, previewWidth: number): DrawingSheet {
  return {
    name: "agent",
    box: box(56, 131 + tint * 66, 272, 62),
    height: 330 - tint * 24,
    corner: "12px",
    above: SIDEBAR,
    marks: [
      { name: "avatar", box: box(8, 8, 46, 46), tint },
      line(64, 18, nameWidth),
      line(226, 18, 34),
      line(64, 37, previewWidth),
    ],
  };
}

export const GENERIC_WINDOW: WindowDrawing = {
  width: 1440,
  height: 900,
  sheets: [
    { name: "window", box: box(0, 0, 1440, 900), height: 0, corner: "12px", marks: [] },
    {
      name: "rail",
      box: box(0, 0, 52, 900),
      height: 110,
      corner: "12px",
      marks: [
        ...Array.from({ length: 8 }, (_, index) => icon(17, 52 + index * 40)),
        icon(17, 772),
        icon(17, 812),
        icon(14, 852, 24),
      ],
    },
    {
      name: "sidebar",
      box: box(52, 0, 280, 895),
      height: 200,
      corner: "12px",
      marks: [icon(248, 11), icon(16, 56), line(44, 61, 96), icon(246, 56), line(16, 104, 22), line(52, 104, 46)],
    },
    {
      name: "chat",
      box: box(332, 0, 1103, 895),
      height: 90,
      corner: "12px",
      marks: [
        icon(16, 11),
        line(44, 16, 42),
        line(96, 16, 74),
        line(850, 16, 96),
        icon(1006, 11),
        icon(1068, 11),
        line(510, 74, 110),
        icon(16, 208),
        line(44, 213, 52),
        line(370, 505, 210),
      ],
    },
    agent(0, 46, 176),
    agent(1, 72, 148),
    agent(2, 92, 164),
    {
      name: "asked",
      box: box(703, 106, 720, 65),
      height: 290,
      corner: "22px",
      above: CHAT,
      marks: [line(18, 18, 118), line(148, 18, 536), line(18, 40, 236)],
    },
    {
      name: "answer",
      box: box(344, 243, 755, 230),
      height: 210,
      corner: "22px",
      above: CHAT,
      marks: [
        line(18, 20, 430),
        line(460, 20, 260),
        line(18, 44, 300),
        line(18, 78, 384),
        icon(18, 112, 34),
        line(66, 119, 92),
        line(66, 135, 40),
        icon(18, 168, 34),
        line(66, 175, 74),
        line(66, 191, 40),
      ],
    },
    {
      name: "answer",
      box: box(344, 533, 628, 40),
      height: 186,
      corner: "22px",
      above: CHAT,
      marks: [line(18, 16, 592)],
    },
    {
      name: "composer",
      box: box(338, 841, 1091, 48),
      height: 250,
      corner: "24px",
      above: CHAT,
      marks: [icon(16, 15), line(46, 20, 128), icon(972, 15), icon(1008, 15), icon(1046, 11, 26)],
    },
  ],
};
