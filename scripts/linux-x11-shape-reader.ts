import { createRequire } from "node:module";
import type * as Koffi from "koffi";

export const SHAPE_BOUNDING = 0;
export const SHAPE_INPUT = 2;

const requireModule = createRequire(import.meta.url);
let readShapeAfterFirstUse: ((xid: number, kind: number) => unknown[]) | undefined;

export function readShape(xid: number, kind: number): unknown[] {
  readShapeAfterFirstUse ??= (() => {
    const koffi: typeof Koffi = requireModule("koffi");
    const x11 = koffi.load("libX11.so.6");
    const xext = koffi.load("libXext.so.6");
    const rectangle = koffi.struct("E2EXShapeRectangle", {
      x: "short",
      y: "short",
      width: "unsigned short",
      height: "unsigned short",
    });
    const display = x11.func("void *XOpenDisplay(const char *name)")(null);
    if (!display) throw new Error("The harness cannot open the X display to read the window shapes.");
    const free = x11.func("int XFree(void *data)");
    const sync = x11.func("int XSync(void *display, int discard)");
    const rectangles = xext.func(
      "E2EXShapeRectangle *XShapeGetRectangles(void *display, unsigned long window, int kind, _Out_ int *count, _Out_ int *ordering)",
    );
    return (window: number, shapeKind: number) => {
      sync(display, 0);
      const count = [0];
      const first = rectangles(display, window, shapeKind, count, [0]);
      if (!count[0]) return [];
      const shape = koffi.decode(first, rectangle, count[0]);
      free(first);
      return shape;
    };
  })();
  return readShapeAfterFirstUse(xid, kind);
}
