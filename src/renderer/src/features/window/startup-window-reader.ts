import {
  type DrawingBox,
  type DrawingSheet,
  type FoundSheet,
  type FoundWindow,
  SHEET_NAMES,
  type SheetName,
} from "@openbot/ui/features/account/window-drawing";

interface ReadSheet extends FoundSheet {
  area: DOMRect;
}

const APP_WINDOW = ".app-window";
const SPLASH = ".app-loading";
const AGENT_LIST_PANE = '.app-frame[data-narrow-pane="workspace"]';
const PAGE_LOADING = "[data-page-loading], .server-connection-workspace > .app-loading";
const NARROW_WINDOW = "(max-width: 720px)";
const SMALLEST_PLACE = 20;
const SMALLEST_AVATAR = 12;
const MARK_LIMIT = 400;
const PICTURE_SIZE = 96;
const PICTURE_TRIES = 30;
const PICTURE_RETRY_MS = 30;
const FEWEST_PAINTED = 0.2;
const HOST_PICTURE = /^openbot-(?:remote-)?(?:avatar|server-logo):/;
const CARD_LIFT = 46;

const PAGE = ":is(main, .conversation-panel)";

const TARGETS: Record<SheetName, string> = {
  window: APP_WINDOW,
  rail: "nav.window-rail, aside.server-rail",
  sidebar: "aside.sidebar",
  chat: PAGE,
  agent: ".sidebar .agent-row",
  asked: ".message-bubble-colored .ui-bubble-content",
  answer: ".ui-bubble-variant-muted .ui-bubble-content",
  composer: ".composer",
  card: `${PAGE} :is(.message-attachment, .awaiting-replies, .first-agent-suggestion-card, .ui-input, .ui-textarea)`,
};

const MOST: Record<SheetName, number> = {
  window: 1,
  rail: 2,
  sidebar: 1,
  chat: 1,
  agent: 14,
  asked: 4,
  answer: 6,
  composer: 1,
  card: 10,
};

const PICTURES = ".agent-avatar, .server-rail img, .window-rail img";

const HEIGHTS: Record<SheetName, (nth: number) => number> = {
  window: () => 0,
  rail: (nth) => 110 + nth * 44,
  sidebar: () => 200,
  chat: () => 90,
  agent: (nth) => Math.max(236, 330 - nth * 24),
  asked: () => 290,
  answer: (nth) => Math.max(150, 210 - nth * 24),
  composer: () => 250,
  card: () => 0,
};

const inlined = new Map<string, Promise<string>>();
const drawn = new WeakMap<Element, string | undefined>();

function overlap(one: DOMRect, two: DOMRect): DOMRect {
  const x = Math.max(one.x, two.x);
  const y = Math.max(one.y, two.y);
  return new DOMRect(
    x,
    y,
    Math.max(0, Math.min(one.right, two.right) - x),
    Math.max(0, Math.min(one.bottom, two.bottom) - y),
  );
}

function within(outer: DOMRect, inner: DOMRect): DrawingBox {
  return {
    x: Math.round(inner.x - outer.x),
    y: Math.round(inner.y - outer.y),
    width: Math.round(inner.width),
    height: Math.round(inner.height),
  };
}

function createVisibleArea(app: HTMLElement): (element: Element) => DOMRect {
  const known = new Map<Element, DOMRect>([[app, app.getBoundingClientRect()]]);
  return function visibleArea(element: Element): DOMRect {
    const cached = known.get(element);
    if (cached) return cached;
    const parent = element.parentElement;
    const inherited = parent ? visibleArea(parent) : app.getBoundingClientRect();
    const clips = getComputedStyle(element).overflow !== "visible";
    const area = clips ? overlap(inherited, element.getBoundingClientRect()) : inherited;
    known.set(element, area);
    return area;
  };
}

function lineBox(text: DOMRect): DOMRect {
  const height = Math.min(8, text.height * 0.5);
  return new DOMRect(text.x, text.y + (text.height - height) / 2, text.width, height);
}

function ownerSheet(sheets: Map<Element, ReadSheet>, element: Element): ReadSheet | undefined {
  let owner: Element | null = element;
  while (owner && !sheets.has(owner)) owner = owner.parentElement;
  return owner && !owner.matches(TARGETS.window) ? sheets.get(owner) : undefined;
}

function pictureCorner(image: HTMLImageElement, avatar: Element): string {
  const own = getComputedStyle(image).borderRadius;
  return own === "0px" ? getComputedStyle(avatar).borderRadius : own;
}

function readAvatars(
  app: HTMLElement,
  sheets: Map<Element, ReadSheet>,
  visibleArea: (element: Element) => DOMRect,
): void {
  [...app.querySelectorAll(PICTURES)].forEach((avatar, index) => {
    const source = avatar.matches("img") ? avatar : (avatar.querySelector("svg, img") ?? avatar);
    const sheet = avatar.closest(SPLASH) ? undefined : ownerSheet(sheets, avatar);
    const full = source.getBoundingClientRect();
    const seen = overlap(full, visibleArea(avatar));
    if (!sheet || seen.width < SMALLEST_AVATAR || seen.height < SMALLEST_AVATAR) return;
    sheet.marks.push({
      name: "avatar",
      box: within(sheet.area, full),
      bare: within(sheet.area, avatar.getBoundingClientRect()),
      tint: index % 3,
      corner: source instanceof HTMLImageElement ? pictureCorner(source, avatar) : undefined,
      source,
    });
  });
}

function readMarks(
  app: HTMLElement,
  sheets: Map<Element, ReadSheet>,
  visibleArea: (element: Element) => DOMRect,
): void {
  const walker = document.createTreeWalker(app, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
    if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
    if (node.parentElement?.closest("svg") || node.matches(`${PICTURES}, ${SPLASH}`)) return NodeFilter.FILTER_REJECT;
    const area = visibleArea(node);
    return area.width && area.height ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
  });
  let count = 0;
  while (count < MARK_LIMIT && walker.nextNode()) {
    const node = walker.currentNode;
    const isIcon = node instanceof SVGSVGElement;
    const element = node instanceof Element ? node : node.parentElement;
    if (!element || (!isIcon && (node instanceof Element || !node.textContent?.trim()))) continue;
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const sheet = ownerSheet(sheets, element);
    if (!sheet) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const found = isIcon ? [element.getBoundingClientRect()] : [...range.getClientRects()].map(lineBox);
    for (const rect of found) {
      const seen = overlap(rect, visibleArea(element));
      if (seen.width < 4 || seen.height < 3) continue;
      sheet.marks.push({ name: isIcon ? "icon" : "line", box: within(sheet.area, seen) });
      count += 1;
    }
  }
}

function findPlaces(app: HTMLElement, name: SheetName): Element[] {
  return [app, ...app.querySelectorAll(TARGETS[name])].filter(
    (element) =>
      element.matches(TARGETS[name]) &&
      !element.closest(SPLASH) &&
      element.checkVisibility({ visibilityProperty: true }),
  );
}

function findApp(): HTMLElement | null {
  return document.querySelector<HTMLElement>(APP_WINDOW);
}

export function showsSheet(name: SheetName): boolean {
  const app = findApp();
  if (!app) return false;
  return findPlaces(app, name).some((element) => {
    const area = element.getBoundingClientRect();
    return area.width >= SMALLEST_PLACE && area.height >= SMALLEST_PLACE;
  });
}

export function showsPage(): boolean {
  if (window.matchMedia(NARROW_WINDOW).matches && document.querySelector(AGENT_LIST_PANE)) return showsSheet("sidebar");
  return !document.querySelector(PAGE_LOADING) && showsSheet("chat");
}

function withoutArea({ area: _area, ...sheet }: ReadSheet): FoundSheet {
  return sheet;
}

export function readAppWindow(most: (name: SheetName) => number): FoundWindow | undefined {
  const app = findApp();
  if (!app) return undefined;
  const origin = app.getBoundingClientRect();
  const visibleArea = createVisibleArea(app);
  const known = new Map<Element, ReadSheet>();
  for (const name of SHEET_NAMES) {
    let nth = 0;
    for (const element of findPlaces(app, name)) {
      if (nth >= most(name)) break;
      if (known.has(element)) continue;
      const area = overlap(element.getBoundingClientRect(), visibleArea(element));
      if (area.width < SMALLEST_PLACE || area.height < SMALLEST_PLACE) continue;
      const under = ownerSheet(known, element);
      known.set(element, {
        name,
        area,
        box: within(origin, area),
        corner: getComputedStyle(element).borderRadius,
        height: name === "card" ? (under?.height ?? 0) + CARD_LIFT : HEIGHTS[name](nth),
        above: under && [...known.values()].indexOf(under),
        marks: [],
      });
      nth += 1;
    }
  }
  readAvatars(app, known, visibleArea);
  readMarks(app, known, visibleArea);
  return {
    left: origin.left,
    top: origin.top,
    width: Math.round(origin.width),
    height: Math.round(origin.height),
    sheets: [...known.values()].map(withoutArea),
  };
}

function inlineAddress(address: string): Promise<string> {
  const known = inlined.get(address);
  if (known) return known;
  const loaded = fetch(address)
    .then((response) => {
      if (!response.ok) throw new Error("The picture did not load.");
      return response.blob();
    })
    .then(
      (blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(reader.error);
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        }),
    )
    .catch((error: unknown) => {
      inlined.delete(address);
      throw error;
    });
  inlined.set(address, loaded);
  return loaded;
}

async function inlineImages(copy: SVGSVGElement): Promise<void> {
  await Promise.all(
    [...copy.querySelectorAll("image")].map(async (image) => {
      const address = image.getAttribute("href");
      if (address && !address.startsWith("data:")) image.setAttribute("href", await inlineAddress(address));
    }),
  );
}

function paintedShare(paper: CanvasRenderingContext2D): number {
  const { data } = paper.getImageData(0, 0, PICTURE_SIZE, PICTURE_SIZE);
  let painted = 0;
  for (let index = 3; index < data.length; index += 4) if ((data[index] ?? 0) > 127) painted += 1;
  return painted / (PICTURE_SIZE * PICTURE_SIZE);
}

async function paintWhole(image: HTMLImageElement): Promise<string | undefined> {
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_SIZE;
  canvas.height = PICTURE_SIZE;
  const paper = canvas.getContext("2d", { willReadFrequently: true });
  if (!paper) return undefined;
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const left = (image.naturalWidth - side) / 2;
  const top = (image.naturalHeight - side) / 2;
  for (let nth = 0; nth < PICTURE_TRIES; nth += 1) {
    paper.clearRect(0, 0, PICTURE_SIZE, PICTURE_SIZE);
    paper.drawImage(image, left, top, side, side, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
    if (paintedShare(paper) >= FEWEST_PAINTED) return canvas.toDataURL("image/webp", 0.8);
    await new Promise((resolve) => window.setTimeout(resolve, PICTURE_RETRY_MS));
  }
  return undefined;
}

async function pictureAddress(source: Element): Promise<string | undefined> {
  if (source instanceof HTMLImageElement) return source.currentSrc;
  const copy = source.cloneNode(true);
  if (!(copy instanceof SVGSVGElement)) return undefined;
  copy.removeAttribute("style");
  await inlineImages(copy);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
}

function hostPicture(source: Element): string | undefined {
  return source instanceof HTMLImageElement && HOST_PICTURE.test(source.currentSrc) ? source.currentSrc : undefined;
}

async function drawPicture(source: Element): Promise<string | undefined> {
  try {
    const address = await pictureAddress(source);
    if (!address) return undefined;
    const image = new Image();
    image.src = address;
    await image.decode();
    return await paintWhole(image);
  } catch {
    return undefined;
  }
}

export async function drawWindowPictures(found: FoundWindow): Promise<void> {
  await Promise.all(
    found.sheets
      .flatMap((sheet) => sheet.marks)
      .map(async (mark) => {
        if (!mark.source) return;
        mark.picture = hostPicture(mark.source) ?? (await drawPicture(mark.source));
        drawn.set(mark.source, mark.picture);
      }),
  );
}

export function missesPictures(found: FoundWindow): boolean {
  return found.sheets.some((sheet) => sheet.marks.some((mark) => mark.source && !mark.picture));
}

export function takeDrawnPictures(found: FoundWindow): boolean {
  const marks = found.sheets.flatMap((sheet) => sheet.marks).filter((mark) => mark.source);
  for (const mark of marks) if (mark.source) mark.picture = hostPicture(mark.source) ?? drawn.get(mark.source);
  return marks.every((mark) => mark.picture || (mark.source && drawn.has(mark.source)));
}

export function readRememberedWindow(): FoundWindow | undefined {
  return readAppWindow((name) => MOST[name]);
}

export function withoutSources(found: FoundWindow): DrawingSheet[] {
  return found.sheets.map((sheet) => ({
    ...sheet,
    marks: sheet.marks.map(({ source: _source, bare, ...mark }) =>
      bare && !mark.picture ? { ...mark, box: bare } : mark,
    ),
  }));
}
