import {
  attachmentReferenceIds,
  expandAttachmentReferences,
  serializeAttachmentReference,
} from "@openbot/contracts/attachment-references";
import { withChatPageTitles } from "@openbot/contracts/chat-page-links";
import { expandChatTagReferences } from "@openbot/contracts/chat-tag-references";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AttachmentSummary, FilePreview } from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import type { AgentMessage } from "@openbot/ui/data";
import {
  type ComposerPasteResult,
  type ComposerSelection,
  expandComposerMentions,
} from "@openbot/ui/features/conversation/ComposerEditor";
import { currentText } from "@openbot/ui/text";
import { writeClipboardText } from "../../clipboard";
import { keptSpaces } from "../../selection-copy";

type PreviewAttachment = (attachment: AttachmentSummary) => Promise<FilePreview>;

export interface PastedComposerCopy {
  sourceIds: string[];
  files: Array<Promise<File>>;
  text: string;
}

interface ClipboardEntry {
  id: string;
  read(): Promise<File>;
}

interface ClipboardSnapshot {
  id: string;
  text: string;
  entries: ClipboardEntry[];
}

let latestCopy: ClipboardSnapshot | undefined;
const originals = new WeakMap<AttachmentSummary, File | Promise<File>>();

export function rememberComposerFile(attachment: AttachmentSummary, file: File): void {
  originals.set(attachment, file);
}

async function readFileContents(source: AttachmentSummary, preview?: PreviewAttachment): Promise<BlobPart> {
  if (source.previewUrl) {
    const response = await fetch(source.previewUrl);
    if (response.ok) return response.blob();
  } else {
    const data = await preview?.(source);
    if (data?.bytes) return new Uint8Array(data.bytes);
  }
  throw new Error(currentText().t("attachment.previewUnavailable"));
}

function loadFile(source: AttachmentSummary, preview?: PreviewAttachment): Promise<File> {
  const found = originals.get(source);
  if (found) return Promise.resolve(found);
  const loaded = readFileContents(source, preview).then(
    (part) => new File([part], source.name, { type: source.mimeType }),
  );
  originals.set(source, loaded);
  void loaded.catch(() => {
    if (originals.get(source) === loaded) originals.delete(source);
  });
  return loaded;
}

function capture(
  body: string,
  attachments: readonly AttachmentSummary[],
  preview?: PreviewAttachment,
): ClipboardSnapshot {
  const included = attachmentReferenceIds(body);
  const parts = body ? [body] : [];
  const entries: ClipboardEntry[] = [];
  for (const source of attachments) {
    if (!included.has(source.id)) parts.push(serializeAttachmentReference(source.name, source.id));
    let pending: Promise<File> | undefined;
    entries.push({
      id: source.id,
      read() {
        pending ??= loadFile(source, preview);
        return pending;
      },
    });
  }
  latestCopy = { id: crypto.randomUUID(), text: parts.join(" "), entries };
  return latestCopy;
}

export async function copiedFileRead(id: string): Promise<void> {
  const entry = latestCopy?.entries.find((item) => item.id === id);
  if (entry) await Promise.allSettled([entry.read()]);
}

function clipboardFormats(copy: ClipboardSnapshot, plainText: string) {
  const element = document.createElement("div");
  element.dataset.openbotComposerFragment = encodeURIComponent(JSON.stringify({ version: 1, copyId: copy.id }));
  plainText.split("\n").forEach((line, index) => {
    if (index > 0) element.append(document.createElement("br"));
    element.append(keptSpaces(line));
  });
  return [
    ["text/plain", plainText],
    ["text/html", element.outerHTML],
  ] as const;
}

export function copyComposerSelection(
  clipboard: DataTransfer,
  text: string,
  attachments: AttachmentSummary[],
  preview?: PreviewAttachment,
): Promise<ReadonlySet<string>> {
  const snapshot = capture(text, attachments, preview);
  const tags = expandChatTagReferences(expandComposerMentions(text));
  const readable = expandAttachmentReferences(tags);
  for (const [type, content] of clipboardFormats(snapshot, readable)) clipboard.setData(type, content);
  return copiedAttachmentIds(snapshot.entries);
}

async function copiedAttachmentIds(entries: ClipboardEntry[]): Promise<ReadonlySet<string>> {
  const reads = entries.map(async (entry) => {
    await entry.read();
    return entry.id;
  });
  const copied = new Set<string>();
  for (const result of await Promise.allSettled(reads)) {
    if (result.status === "fulfilled") copied.add(result.value);
  }
  return copied;
}

export function copyChatMessage(message: AgentMessage, plainText: string, preview?: PreviewAttachment) {
  const files = message.attachments;
  return files?.length
    ? copyMessageWithAttachments(withChatPageTitles(message.body), plainText, files, preview)
    : writeClipboardText(plainText);
}

async function copyMessageWithAttachments(
  body: string,
  plainText: string,
  attachments: AttachmentSummary[],
  preview?: PreviewAttachment,
): Promise<void> {
  const copy = capture(body, attachments, preview);
  try {
    const formats = clipboardFormats(copy, plainText);
    const blobs = formats.map(([type, content]) => [type, new Blob([content], { type })] as const);
    const item = new ClipboardItem(Object.fromEntries(blobs));
    await navigator.clipboard.write([item]);
  } catch {
    await writeClipboardText(plainText);
  }
}

function fragmentId(markup: string): string | undefined {
  if (markup.length > 12 * INPUT_LIMITS.messageText) return;
  const marker = markup.match(/data-openbot-composer-fragment=["']([^"']+)["']/u)?.[1];
  if (!marker) return;
  try {
    const json = decodeURIComponent(marker);
    if (json.length > 1024) return;
    const token = JSON.parse(json);
    if (!isDynamicRecord(token) || token.version !== 1) return;
    if (isString(token.copyId) && token.copyId.length <= 128) return token.copyId;
  } catch {
    return;
  }
}

function readComposerCopy(clipboard: DataTransfer): PastedComposerCopy | null {
  const snapshot = latestCopy;
  if (!snapshot || fragmentId(clipboard.getData("text/html")) !== snapshot.id) return null;
  const sourceIds: string[] = [];
  const files: Promise<File>[] = [];
  for (const entry of snapshot.entries) {
    sourceIds.push(entry.id);
    files.push(entry.read());
  }
  return { text: snapshot.text, sourceIds, files };
}

export function pasteComposerCopy(
  clipboard: DataTransfer,
  selection: ComposerSelection,
  insert: (
    files: Promise<File>[],
    at: ComposerSelection,
    copy: PastedComposerCopy,
  ) => Promise<ComposerPasteResult | undefined>,
) {
  const snapshot = readComposerCopy(clipboard);
  if (snapshot) return insert(snapshot.files, selection, snapshot);
}
