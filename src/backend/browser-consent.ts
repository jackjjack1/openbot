import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import type { WebContents } from "electron";

export const CONSENT_WORLD = 1_019;

const WATCH_MS = 15_000;

const logger = createOpenBotLogger("browser-consent");

const REJECT_SELECTORS = [
  "#onetrust-reject-all-handler",
  "#CybotCookiebotDialogBodyButtonDecline",
  "#didomi-notice-disagree-button",
  ".cky-btn-reject",
  ".cmplz-btn.cmplz-deny",
  ".osano-cm-denyAll",
  ".iubenda-cs-reject-btn",
  "[data-testid='uc-deny-all-button']",
];

const REJECT_LABEL = new RegExp(
  `^(?:${[
    "(?:reject|decline|deny|refuse|disagree)(?: all)?(?: (?:optional |non essential |additional )?cookies)?",
    "(?:i )?do not (?:accept|agree)",
    "(?:use |allow |accept )?(?:strictly )?(?:necessary|essential|required) (?:cookies )?only",
    "(?:use |allow |accept )?only (?:strictly )?(?:necessary|essential|required)(?: cookies)?",
    "continue without (?:accepting|agreeing|consent)",
    "(?:alle )?(?:cookies )?ablehnen",
    "nur (?:notwendige|essenzielle|erforderliche)(?: cookies)?(?: (?:akzeptieren|zulassen|erlauben|verwenden))?",
    "(?:tout )?refuser(?: tout)?",
    "continuer sans accepter",
    "rechazar(?: todo| todas)?(?: las cookies)?",
    "rifiuta(?: tutto| tutti)?",
    "odrzuć(?: wszystkie)?",
    "(?:alles )?weigeren",
    "rejeitar(?: tudo| todos)?",
  ].join("|")})$`,
  "u",
);

const ACCEPT_LABEL = new RegExp(
  `(?:^| )(?:${[
    "accept|agree|allow|enable all|ok(?:ay)?(?= |$)|got it|understood|consent",
    "akzeptier|zustimm|einverstanden|erlaub|zulassen|verstanden",
    "accepte|autorise|compris|d accord",
    "acept|permitir|entendido|de acuerdo",
    "accett|acconsent|consenti|ho capito",
    "akceptuj|zaakceptuj|zgadzam|zezwól|zezwalam|rozumiem",
    "accepteer|akkoord|toestaan|begrepen",
    "aceit|concordo|entendi",
  ].join("|")})`,
  "u",
);

const COOKIE_WORD = /cookie|ciastecz/u;

const SITE_VOICE = new RegExp(
  `(?:^| )(?:${[
    "we|us|our|you|your|(?:this|the|our) (?:site|website|web|page|app|service)|(?:web)?site uses",
    "wir|uns|unser\\S*|sie|ihr\\S*|dein\\S*|(?:diese|unsere) \\S*(?:seite|site)",
    "nous|notre|nos|vous|votre|vos|(?:ce|le|notre) site",
    "nuestr\\S*|usted|utilizamos|usamos|(?:este|esta|nuestro|nuestra) (?:sitio|web|página)",
    "noi|nostr\\S*|tuo|tua|utilizziamo|usiamo|(?:questo|il nostro) sito",
    "nasz\\S*|tw[oó]j\\S*|używamy|korzystamy|wykorzystujemy|stosujemy|(?:ta|nasza) (?:strona|witryna)",
    "wij|onze|ons|jouw|uw|deze (?:site|website|webpagina)",
    "nós|noss\\S*|você|(?:este|nosso) site",
  ].join("|")})(?= |$)`,
  "u",
);

const CONSENT_NAME = /cookie|consent|gdpr|cmp/iu;

const NOTICE_NAME = /cookie|consent|gdpr/iu;

const CONSENT_SCRIPT = String.raw`(() => {
  if (globalThis.__openbotConsent) return;
  globalThis.__openbotConsent = true;
  const selectors = ${JSON.stringify(REJECT_SELECTORS)};
  const rejectLabel = new RegExp(${JSON.stringify(REJECT_LABEL.source)}, "u");
  const acceptLabel = new RegExp(${JSON.stringify(ACCEPT_LABEL.source)}, "u");
  const cookieWord = new RegExp(${JSON.stringify(COOKIE_WORD.source)}, "u");
  const siteVoice = new RegExp(${JSON.stringify(SITE_VOICE.source)}, "u");
  const consentName = new RegExp(${JSON.stringify(CONSENT_NAME.source)}, "iu");
  const noticeName = new RegExp(${JSON.stringify(NOTICE_NAME.source)}, "iu");
  const candidates = "button, [role=button], input[type=button], input[type=submit], a";
  let done = false;
  let timer = 0;
  const watched = new WeakSet();

  const roots = () => {
    const found = [document];
    for (let index = 0; index < found.length && index < 50; index++) {
      for (const element of found[index].querySelectorAll("*")) if (element.shadowRoot) found.push(element.shadowRoot);
    }
    return found;
  };
  const visible = (element) => {
    if (element.getClientRects().length === 0 || element.disabled) return false;
    const style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  const words = (text) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const label = (element) => words(element.getAttribute("aria-label") || element.innerText || element.value || "");
  const safeLink = (element) => {
    if (element.tagName !== "A") return true;
    const href = element.getAttribute("href");
    return !href || href.startsWith("#") || href.startsWith("javascript:");
  };
  const parentOf = (node) => node.parentElement || node.getRootNode().host;
  const inside = (element, container) => {
    let node = element;
    while (node && node !== container) node = parentOf(node);
    return Boolean(node);
  };
  const standsAlone = (link) =>
    ![...link.parentNode.childNodes].some((node) => node.nodeName !== "A" && /\p{L}/u.test(node.textContent));
  const sentences = (container, target, limit) => {
    const found = [];
    let current = "";
    const end = () => {
      const sentence = words(current);
      current = "";
      if (sentence) found.push(sentence);
    };
    const read = (node) => {
      for (const child of [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes]) {
        if (found.length >= limit) return;
        if (child.nodeType === Node.TEXT_NODE) {
          const parts = child.data.split(/[!?·|•]+|\.(?=\s|$)/u);
          parts.forEach((part, index) => {
            if (index > 0) end();
            current += part;
          });
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        if (child.matches("style, script, noscript, template, select, textarea, button, [role=button], input")) continue;
        if (child.matches("footer, nav") && !inside(target, child)) continue;
        if (child.tagName === "A" && standsAlone(child)) continue;
        const display = getComputedStyle(child).display;
        if (display === "none") continue;
        const block = child.tagName === "BR" || !(display.startsWith("inline") || display === "contents");
        if (block) end();
        read(child);
        if (block) end();
      }
    };
    read(container);
    end();
    return found.slice(0, limit);
  };
  const isBox = (node) => {
    const role = node.getAttribute("role");
    const position = getComputedStyle(node).position;
    return (
      node.tagName === "DIALOG" ||
      role === "dialog" ||
      role === "alertdialog" ||
      node.getAttribute("aria-modal") === "true" ||
      position === "fixed" ||
      position === "sticky" ||
      consentName.test(node.id) ||
      consentName.test(node.getAttribute("class") || "")
    );
  };
  const named = (node) =>
    [node.id, node.getAttribute("class"), node.getAttribute("aria-label")].some((name) => noticeName.test(name || ""));
  const offersAccept = (container, all) =>
    all.some((root) =>
      [...root.querySelectorAll(candidates)].some((element) => {
        const text = label(element);
        return (
          text.length <= 60 && acceptLabel.test(text) && !rejectLabel.test(text) && inside(element, container) && visible(element)
        );
      }),
    );
  const showsNotice = (container, target, all) => {
    if (named(container)) return sentences(container, target, 40).some((sentence) => cookieWord.test(sentence));
    return (
      offersAccept(container, all) &&
      sentences(container, target, 3).some((sentence) => cookieWord.test(sentence) && siteVoice.test(sentence))
    );
  };
  const fillsWindow = (node) => {
    const { width, height } = node.getBoundingClientRect();
    return width >= innerWidth * 0.8 && height >= innerHeight * 0.8;
  };
  const inBanner = (target, all) => {
    const namesCookies = cookieWord.test(label(target));
    let panel = null;
    let node = target;
    for (let depth = 0; node && node !== document.body && node !== document.documentElement && depth < 15; depth++) {
      const page = fillsWindow(node);
      if (node.getBoundingClientRect().height <= innerHeight + 1 && isBox(node)) {
        if (namesCookies) return true;
        const banner = page ? panel : node;
        const overlay = !page || (panel && node.innerText.trim() === panel.innerText.trim());
        if (overlay && showsNotice(banner, target, all)) return true;
      }
      if (!page) panel = node;
      node = parentOf(node);
    }
    return false;
  };
  const find = (all) => {
    for (const root of all) {
      for (const selector of selectors) {
        const element = root.querySelector(selector);
        if (element && visible(element)) return element;
      }
    }
    for (const root of all) {
      for (const element of root.querySelectorAll(candidates)) {
        const text = label(element);
        if (text.length > 0 && text.length <= 60 && rejectLabel.test(text) && safeLink(element) && visible(element) && inBanner(element, all))
          return element;
      }
    }
    return null;
  };
  const observer = new MutationObserver(() => {
    if (!done && !timer) timer = setTimeout(scan, 250);
  });
  const options = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style", "hidden", "aria-hidden", "open"],
  };
  const watch = (all) => {
    for (const root of all) {
      if (watched.has(root)) continue;
      watched.add(root);
      observer.observe(root === document ? document.documentElement : root, options);
    }
  };
  const stop = () => {
    done = true;
    globalThis.__openbotConsent = "stopped";
    clearTimeout(timer);
    observer.disconnect();
  };
  globalThis.__openbotConsentStop = stop;
  function scan() {
    timer = 0;
    if (done) return;
    const all = roots();
    watch(all);
    const target = find(all);
    if (!target) return;
    stop();
    target.click();
  }
  setTimeout(stop, ${WATCH_MS});
  scan();
})();`;

export function refuseCookieBanners(contents: WebContents): void {
  const url = contents.getURL();
  if (!url.startsWith("https://") && !url.startsWith("http://")) return;
  void contents
    .executeJavaScriptInIsolatedWorld(CONSENT_WORLD, [{ code: CONSENT_SCRIPT }])
    .catch((error: unknown) => logger.debug("Cookie banner script stopped", { error: toLogValue(error) }));
}

export function stopCookieBanners(contents: WebContents): void {
  if (contents.isDestroyed()) return;
  void contents
    .executeJavaScriptInIsolatedWorld(CONSENT_WORLD, [{ code: "globalThis.__openbotConsentStop?.()" }])
    .catch(() => undefined);
}
