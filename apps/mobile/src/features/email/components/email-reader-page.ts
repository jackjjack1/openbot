import {
  cleanEmailHtml,
  EMAIL_CID_ATTRIBUTE,
  type EmailHtmlContent,
  emailHtmlDocument,
} from "@openbot/brand/email-html";

const MAX_PAGE_HEIGHT = 100_000;
const MIN_SCALE = 0.25;

const PHONE_STYLE = [
  "html{overflow:hidden;-webkit-text-size-adjust:100%}",
  "body{padding:0;font-size:16px;overflow-wrap:anywhere}",
  "body,table,td,div{min-width:0!important}",
  "table,div{max-width:100%}",
  "img{max-width:100%!important;height:auto}",
  "img:not([src]){display:none!important}",
  "a:has(>[data-picture-label]:only-child){color:#64748b;font-weight:600}",
  "pre{white-space:pre-wrap;overflow-wrap:anywhere}",
  "body>p,body>pre{margin-inline:12px}",
].join("");

function observeSize(element: HTMLIFrameElement, page: Document, report: (height: number) => void) {
  const root = page.documentElement;
  let lastHeight = -1;
  let lastWidth = 0;
  const measure = () => {
    const width = window.innerWidth;
    if (!width || !page.defaultView) return;
    if (lastWidth !== width) {
      element.style.width = `${width}px`;
      lastWidth = width;
    }
    const fullWidth =
      root.scrollWidth > width / MIN_SCALE ? element.clientWidth : Math.max(element.clientWidth, root.scrollWidth);
    const scale = width / fullWidth;
    if (fullWidth > element.clientWidth) element.style.width = `${fullWidth}px`;
    const height = Math.ceil(root.getBoundingClientRect().height);
    if (height > MAX_PAGE_HEIGHT) return report(-1);
    element.style.transform = `scale(${scale})`;
    element.style.height = `${height}px`;
    const fitted = Math.ceil(height * scale);
    if (fitted === lastHeight) return;
    lastHeight = fitted;
    report(fitted);
  };
  const observer = new ResizeObserver(measure);
  observer.observe(root);
  window.addEventListener("resize", measure);
  page.addEventListener("load", measure, true);
  page.addEventListener("error", measure, true);
  measure();
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", measure);
    page.removeEventListener("load", measure, true);
    page.removeEventListener("error", measure, true);
  };
}

declare const ReactNativeWebView: { postMessage: (data: string) => void };
const pictures = new Map<string, Promise<string | null>>();
const waiting = new Map<string, (uri: string | null) => void>();

function readPicture(id: string) {
  let picture = pictures.get(id);
  if (!picture) {
    picture = new Promise<string | null>((resolve) => {
      waiting.set(id, resolve);
      ReactNativeWebView.postMessage(`inline:${id}`);
    });
    pictures.set(id, picture);
  }
  return picture;
}

function receivePicture(id: string, uri: string | null) {
  waiting.get(id)?.(uri);
  waiting.delete(id);
}

function attach(element: HTMLIFrameElement, remote: boolean) {
  const page = element.contentDocument;
  const view = page?.defaultView;
  if (!page?.body || !view) {
    ReactNativeWebView.postMessage("failed");
    return;
  }
  const style = page.createElement("style");
  style.textContent = PHONE_STYLE;
  page.head.append(style);
  const follow = (event: MouseEvent) => {
    const target = event.target;
    const link = target instanceof view.Element && target.closest("a[href],area[href]");
    if (!link) return;
    event.preventDefault();
    const url = link.getAttribute("href")?.trim();
    if (event.isTrusted && url) ReactNativeWebView.postMessage(`link:${url}`);
  };
  page.addEventListener("click", follow, true);
  const images = Array.from(page.querySelectorAll<HTMLImageElement>("img:not([src])"));
  const inline: HTMLImageElement[] = [];
  for (const image of images) {
    if (image.hasAttribute(EMAIL_CID_ATTRIBUTE)) inline.push(image);
    else if (image.alt) {
      const label = page.createElement("span");
      label.dataset.pictureLabel = "";
      label.textContent = image.alt;
      image.replaceWith(label);
    } else image.remove();
  }
  let pending = inline.length;
  const stop = observeSize(element, page, (height) => {
    if (height !== 0 || !pending) ReactNativeWebView.postMessage(`size:${height}:${remote ? 1 : 0}`);
  });
  let active = true;
  const cleanup = () => {
    active = false;
    stop();
    page.removeEventListener("click", follow, true);
  };
  const loadPictures = async () => {
    for (const image of inline) {
      const id = image.getAttribute(EMAIL_CID_ATTRIBUTE) ?? "";
      const uri = await readPicture(id);
      if (!active) return;
      pending--;
      if (uri) {
        image.loading = "eager";
        image.src = uri;
      } else image.replaceWith(image.alt);
    }
  };
  void loadPictures();
  return cleanup;
}

function start() {
  const input: { source: string | EmailHtmlContent; title: string; prepare: boolean } = JSON.parse(
    document.getElementById("message")?.textContent ?? "",
  );
  const element = document.createElement("iframe");
  element.setAttribute("sandbox", "allow-same-origin");
  element.referrerPolicy = "no-referrer";
  element.title = input.title;
  let stop: (() => void) | undefined;
  const render = (content: EmailHtmlContent, showPictures: boolean) => {
    stop?.();
    element.style.visibility = "hidden";
    element.onload = () => {
      stop = attach(element, content.remote);
      element.style.visibility = "visible";
      if (!showPictures && input.prepare) {
        requestAnimationFrame(() => {
          ReactNativeWebView.postMessage(`prepared:${content.remote ? 1 : 0}:${content.html}`);
        });
      }
    };
    element.srcdoc = emailHtmlDocument(content, showPictures);
  };
  const showPictures = (original: string) => render(cleanEmailHtml(original, true), true);
  Object.assign(window, { openbotEmail: { receivePicture, showPictures } });
  render(typeof input.source === "string" ? cleanEmailHtml(input.source, false) : input.source, false);
  document.body.append(element);
}

try {
  start();
} catch {
  ReactNativeWebView.postMessage("failed");
}
