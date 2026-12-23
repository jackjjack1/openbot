import { Effect } from "effect";
import { automationContextId, isFiniteNumber, recordValue, type SendCommand } from "./browser-cdp-values";
import { browserFailure } from "./browser-effects";

export interface CaptchaArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

const CAPTCHA_AREA_FUNCTION = String.raw`function(secrets) {
  const CHECK_HOSTS = ["challenges.cloudflare.com", "hcaptcha.com", "captcha-delivery.com", "arkoselabs.com", "funcaptcha.com", "geetest.com"];
  const RECAPTCHA_HOSTS = ["www.google.com", "recaptcha.google.com", "recaptcha.net", "www.recaptcha.net"];
  const CHECK_ELEMENT = "#px-captcha, .cf-turnstile, [class*='geetest' i], [id*='captcha' i], [class*='captcha' i], img[src*='captcha' i]";
  const compact = (value) => value.replace(/\s+/g, "");
  const holds = (value) => typeof value === "string" && secrets.some((secret) => value.includes(secret));
  const shown = (element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const clipped = (rect) => {
    const x = Math.max(0, Math.floor(rect.left));
    const y = Math.max(0, Math.floor(rect.top));
    return { x, y, width: Math.min(innerWidth, Math.ceil(rect.right)) - x, height: Math.min(innerHeight, Math.ceil(rect.bottom)) - y };
  };
  const overlaps = (area, rect) =>
    rect.left <= area.x + area.width && rect.right >= area.x && rect.top <= area.y + area.height && rect.bottom >= area.y;
  const elements = [];
  const texts = [];
  const roots = [document];
  while (roots.length) {
    const walker = document.createTreeWalker(roots.pop(), NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.data.trim()) texts.push(node);
        continue;
      }
      elements.push(node);
      if (node.shadowRoot) roots.push(node.shadowRoot);
    }
  }
  const isFrame = (element) => element.localName === "iframe" || element.localName === "frame";
  const isCheckFrame = (element) => {
    if (!isFrame(element) || !URL.canParse(element.src)) return false;
    const { protocol, hostname, pathname } = new URL(element.src);
    if (protocol !== "https:") return false;
    if (CHECK_HOSTS.some((host) => hostname === host || hostname.endsWith("." + host))) return true;
    return RECAPTCHA_HOSTS.includes(hostname) && /^\/recaptcha\/(api2|enterprise)\//.test(pathname);
  };
  const textRects = (node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()];
  };
  const safe = (area) => {
    for (const element of elements) {
      const risky =
        (element.localName === "input" && element.type === "password") ||
        (isFrame(element) && !isCheckFrame(element)) ||
        ("value" in element && holds(String(element.value))) ||
        [...element.attributes].some((attribute) => holds(attribute.value));
      if (risky && [...element.getClientRects()].some((rect) => overlaps(area, rect))) return false;
    }
    const visibleText = texts.filter((node) => textRects(node).some((rect) => overlaps(area, rect)));
    const joined = compact(visibleText.map((node) => node.data).join(""));
    return !secrets.some((secret) => joined.includes(compact(secret)));
  };
  const areas = elements
    .filter((element) => (isCheckFrame(element) || element.matches(CHECK_ELEMENT)) && element !== document.body && element !== document.documentElement && shown(element))
    .map((element) => clipped(element.getBoundingClientRect()))
    .filter((area) => area.width >= 40 && area.height >= 20)
    .sort((left, right) => right.width * right.height - left.width * left.height);
  return areas.find(safe) ?? null;
}`;

export const findCaptchaArea = Effect.fn("Browser.findCaptchaArea")(function* (
  send: SendCommand,
  secrets: readonly string[],
) {
  const executionContextId = yield* automationContextId(send);
  const found = yield* send("Runtime.callFunctionOn", {
    executionContextId,
    functionDeclaration: CAPTCHA_AREA_FUNCTION,
    arguments: [{ value: secrets }],
    returnByValue: true,
  });
  if (recordValue(found.exceptionDetails))
    return yield* browserFailure(new Error("The page could not be checked for a security check."));
  const area = recordValue(recordValue(found.result)?.value);
  const { x, y, width, height } = area ?? {};
  return isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(width) && isFiniteNumber(height)
    ? ({ x, y, width, height } satisfies CaptchaArea)
    : null;
});

export function sameCaptchaArea(left: CaptchaArea, right: CaptchaArea | null): boolean {
  return (
    right !== null &&
    left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height
  );
}
