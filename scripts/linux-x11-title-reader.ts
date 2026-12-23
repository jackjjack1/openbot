import { createRequire } from "node:module";
import type * as Koffi from "koffi";

const requireModule = createRequire(import.meta.url);
const MAX_TITLE_LONGS = 1024;

export function readX11Titles(xids: readonly number[]): string[] {
  const koffi: typeof Koffi = requireModule("koffi");
  const x11 = koffi.load("libX11.so.6");
  const display = x11.func("void *XOpenDisplay(const char *name)")(null);
  if (!display) throw new Error("Cannot open the X11 display.");
  const atom = x11.func("unsigned long XInternAtom(void *display, const char *name, int only)");
  const free = x11.func("int XFree(void *data)");
  const property = x11.func(
    "int XGetWindowProperty(void *display, unsigned long window, unsigned long property, long offset, long length, int remove, unsigned long type, _Out_ unsigned long *actual, _Out_ int *format, _Out_ unsigned long *items, _Out_ unsigned long *after, _Out_ void **data)",
  );
  const titles = xids.map((xid) => {
    const items = [0];
    const data = [null];
    property(
      display,
      xid,
      atom(display, "_NET_WM_NAME", 0),
      0,
      MAX_TITLE_LONGS,
      0,
      atom(display, "UTF8_STRING", 0),
      [0],
      [0],
      items,
      [0],
      data,
    );
    if (!data[0]) throw new Error("The window has no X11 title.");
    const title = Buffer.from(koffi.decode(data[0], "uint8_t", items[0] ?? 0)).toString("utf8");
    free(data[0]);
    return title;
  });
  x11.func("int XCloseDisplay(void *display)")(display);
  return titles;
}
