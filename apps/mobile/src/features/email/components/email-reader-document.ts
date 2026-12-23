import type { EmailHtmlContent } from "@openbot/brand/email-html";
import { EMAIL_LIMITS } from "@openbot/contracts/ipc";
import { EMAIL_READER_SCRIPT } from "./email-reader-script.generated";

export function emailReaderDocument(source: string | EmailHtmlContent, title: string, prepare = true) {
  const data = JSON.stringify({
    source,
    title,
    prepare: prepare && typeof source === "string" && source.length <= EMAIL_LIMITS.html,
  }).replaceAll("<", "\\u003c");
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="referrer" content="no-referrer">',
    "<style>body{margin:0;overflow:hidden}iframe{position:fixed;top:0;left:0;width:100%;height:1px;border:0;transform-origin:top left}</style>",
    "</head><body>",
    `<script type="application/json" id="message">${data}</script>`,
    `<script>${EMAIL_READER_SCRIPT}</script>`,
    "</body></html>",
  ].join("");
}

export function preparedEmailReaderDocument(data: string, title: string) {
  const match = /^prepared:([01]):/u.exec(data);
  if (!match || data.length > EMAIL_LIMITS.html + match[0].length) return null;
  return emailReaderDocument({ remote: match[1] === "1", html: data.slice(match[0].length) }, title);
}

export function showEmailPictures(source: string) {
  return `window.openbotEmail?.showPictures(${JSON.stringify(source)});true;`;
}
