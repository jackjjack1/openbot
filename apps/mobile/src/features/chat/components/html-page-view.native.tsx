import * as Linking from "expo-linking";
import { useMemo, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { WebView } from "react-native-webview";
import { useUniwind } from "uniwind";
import { useText } from "@/shared/lib/text";
import { htmlPageDocument, htmlPageReplyScript, parseHtmlPageMessage } from "../model/html-page-document";
import type { HtmlPageProps } from "./html-page";
import { copyToClipboard } from "./use-copy-message";

const TAP_WINDOW_MS = 1_000;
const REPEAT_LOSS_WINDOW_MS = 60_000;
const PAGE_ADDRESS = "about:blank";
const ANDROID = Platform.OS === "android";

const HEIGHT_REPORT = `(()=>{const root=document.documentElement;let last=-1,queued=false;const report=()=>{queued=false;const height=Math.ceil(root.getBoundingClientRect().height);if(height===last)return;last=height;window.ReactNativeWebView.postMessage(String(height));};const queue=()=>{if(queued)return;queued=true;requestAnimationFrame(report);};new ResizeObserver(queue).observe(root);report();})();true;`;

const READY_MESSAGE = "ready";
const READY_REPORT = `window.ReactNativeWebView.postMessage("${READY_MESSAGE}");true;`;

function openWebLink(url: string): void {
  if (/^https?:/iu.test(url)) void Linking.openURL(url);
}

export function HtmlPageView({
  source,
  title,
  mode,
  scripts = false,
  insets = { top: 0, bottom: 0 },
  onHeight,
  onFailed,
  onMessage,
  quoteLabel,
  onQuote,
  coveredBottom = 0,
  onReady,
}: HtmlPageProps) {
  const { t } = useText();
  const { theme } = useUniwind();
  const appearance = theme === "dark" ? "dark" : "light";
  const screen = mode === "screen";
  const lastTouch = useRef(0);
  const webView = useRef<WebView<object>>(null);
  const bridged = scripts && onMessage !== undefined;
  const [restarts, setRestarts] = useState(0);
  const lastRestart = useRef(0);
  const processGone = () => {
    if (Date.now() - lastRestart.current < REPEAT_LOSS_WINDOW_MS) {
      onFailed?.();
      return;
    }
    lastRestart.current = Date.now();
    setRestarts((count) => count + 1);
  };
  const html = useMemo(
    () => htmlPageDocument({ source, appearance, screen, scripts, bridged, top: insets.top, bottom: insets.bottom }),
    [source, appearance, screen, scripts, bridged, insets.top, insets.bottom],
  );
  const tapped = () => screen && Date.now() - lastTouch.current < TAP_WINDOW_MS;
  const receive = (data: string) => {
    if (data === READY_MESSAGE) {
      onReady?.();
      return;
    }
    const message = parseHtmlPageMessage(data);
    if (!message) return;
    const reply = (accepted: boolean) => webView.current?.injectJavaScript(htmlPageReplyScript(message.id, accepted));
    if (message.type === "open-link") {
      reply(true);
      if (tapped()) openWebLink(message.url);
      return;
    }
    if (message.type !== "message" || !onMessage || !tapped()) {
      reply(false);
      return;
    }
    onMessage(message.text);
    reply(true);
  };
  const quote = scripts && onQuote && quoteLabel ? { label: quoteLabel, send: onQuote } : null;
  const measured = scripts && !screen && onHeight ? onHeight : undefined;
  return (
    <View
      style={{ flex: 1, paddingBottom: ANDROID ? coveredBottom : 0 }}
      onTouchStart={() => {
        lastTouch.current = Date.now();
      }}
    >
      <WebView
        ref={webView}
        key={`${scripts ? "scripts" : "static"}-${quote ? "quote" : "plain"}-${measured ? "measured" : "fixed"}-${restarts}`}
        source={{ html, baseUrl: PAGE_ADDRESS }}
        originWhitelist={["*"]}
        incognito={!ANDROID}
        domStorageEnabled={false}
        thirdPartyCookiesEnabled={false}
        allowsLinkPreview={false}
        contentInsetAdjustmentBehavior="never"
        contentInset={coveredBottom > 0 ? { top: 0, left: 0, right: 0, bottom: coveredBottom } : undefined}
        scrollEnabled={screen}
        javaScriptEnabled={scripts}
        injectedJavaScript={measured ? HEIGHT_REPORT : bridged ? READY_REPORT : undefined}
        onLoadEnd={onReady}
        onMessage={
          measured
            ? (event: { nativeEvent: { data: string } }) => {
                const height = Number(event.nativeEvent.data);
                if (Number.isFinite(height) && height > 0) measured(height);
              }
            : bridged
              ? (event: { nativeEvent: { data: string } }) => receive(event.nativeEvent.data)
              : undefined
        }
        menuItems={
          quote
            ? [
                { key: "quote", label: quote.label },
                { key: "copy", label: t("common.copy") },
              ]
            : undefined
        }
        onCustomMenuSelection={
          quote
            ? ({ nativeEvent }) => {
                const text = nativeEvent.selectedText.replace(/\s+/gu, " ").trim();
                if (!text) return;
                if (nativeEvent.key === "copy")
                  void copyToClipboard(nativeEvent.selectedText, "mobile.browser.notice.copyFailed", t);
                else quote.send(text);
              }
            : undefined
        }
        onShouldStartLoadWithRequest={(request) => {
          if (request.url === PAGE_ADDRESS || request.url.startsWith(`${PAGE_ADDRESS}#`)) return true;
          if (ANDROID) {
            if (tapped()) openWebLink(request.url);
            return false;
          }
          if (!request.isTopFrame) return true;
          if (tapped() && request.navigationType === "click") openWebLink(request.url);
          return false;
        }}
        onOpenWindow={(event) => {
          if (tapped()) openWebLink(event.nativeEvent.targetUrl);
        }}
        onRenderProcessGone={processGone}
        onContentProcessDidTerminate={processGone}
        accessibilityLabel={title}
        style={{ flex: 1, backgroundColor: "transparent" }}
      />
    </View>
  );
}
