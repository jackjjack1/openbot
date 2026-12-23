import {
  CHAT_VISUAL_STORAGE_STAND_IN,
  type ChatVisualAppearance,
  type ChatVisualDocumentOptions,
  type ChatVisualMessage,
  chatVisualAppTheme,
  chatVisualDocument,
  chatVisualReplyMessage,
  chatVisualStaticDocument,
  parseChatVisualMessage,
} from "@openbot/contracts/chat-visual";

const PAGE_MARGIN_Y = 12;
const PAGE_MARGIN_X = 16;
const FORM_POLICY = `<meta http-equiv="Content-Security-Policy" content="form-action 'none'">`;
const PAGE_BRIDGE = `<script>addEventListener("message",(event)=>{const data=event.data;if(event.source===window&&data&&data.jsonrpc==="2.0"&&typeof data.method==="string"&&data.id!==undefined)window.ReactNativeWebView.postMessage(JSON.stringify(data));});</script>`;

export function htmlPageDocument({
  source,
  appearance,
  screen,
  scripts,
  bridged,
  top,
  bottom,
}: {
  source: string;
  appearance: ChatVisualAppearance;
  screen: boolean;
  scripts: boolean;
  bridged: boolean;
  top: number;
  bottom: number;
}): string {
  const padding = `${top + PAGE_MARGIN_Y}px ${PAGE_MARGIN_X}px ${bottom + PAGE_MARGIN_Y}px`;
  const storage = `<script>${CHAT_VISUAL_STORAGE_STAND_IN}</script>`;
  const scriptHead = bridged ? PAGE_BRIDGE : scripts ? storage : "";
  const options: ChatVisualDocumentOptions = {
    theme: { ...chatVisualAppTheme(appearance), "--background": "transparent" },
    appearance,
    bootstrap: bridged,
    head: `${FORM_POLICY}${scriptHead}${screen ? `<style>:root{padding:${padding}}</style>` : ""}`,
  };
  return scripts ? chatVisualDocument(source, options) : chatVisualStaticDocument(source, options);
}

export function parseHtmlPageMessage(data: string): Extract<ChatVisualMessage, { id: number | string }> | null {
  try {
    const message = parseChatVisualMessage(JSON.parse(data));
    return message && "id" in message ? message : null;
  } catch {
    return null;
  }
}

export function htmlPageReplyScript(id: number | string, accepted: boolean): string {
  return `window.postMessage(${JSON.stringify(chatVisualReplyMessage(id, accepted ? {} : null))},"*");true;`;
}
