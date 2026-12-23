import { ATTACHMENT_PREVIEW_SOURCE_PIXELS } from "@openbot/contracts/team-protocol/attachment-preview-v1";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { Cause, Effect } from "effect";
import { ClipboardItem, clipboard, nativeImage, type Session } from "electron";
import { PNG_SIGNATURE } from "./agent-image-fit";

const ATTACHMENT_PROTOCOLS = new Set(["openbot-attachment:", "openbot-remote-attachment:"]);
const READ_DEADLINE_MS = 10_000;
const CHROMIUM_COPY_DEADLINE_MS = 2_000;
const CHROMIUM_COPY_POLL_MS = 50;
const MAX_BYTES = 32 * 1024 * 1024;
const logger = createOpenBotLogger("chat-image-clipboard");

function attachmentAddress(source: string): string | null {
  const url = URL.parse(source);
  if (!url || !ATTACHMENT_PROTOCOLS.has(url.protocol)) return null;
  url.search = "";
  return url.toString();
}

async function readAttachment(session: Session, address: string): Promise<Buffer | null> {
  const signal = AbortSignal.timeout(READ_DEADLINE_MS);
  const response = await session.fetch(`${address}?open=1`, { signal });
  if (!response.ok || Number(response.headers.get("Content-Length")) > MAX_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const file = Buffer.from(await response.arrayBuffer());
  return file.length <= MAX_BYTES ? file : null;
}

function isCopyablePng(file: Buffer): boolean {
  if (file.length < 24 || !file.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  const pixels = file.readUInt32BE(16) * file.readUInt32BE(20);
  return pixels > 0 && pixels <= ATTACHMENT_PREVIEW_SOURCE_PIXELS && !nativeImage.createFromBuffer(file).isEmpty();
}

async function holdsChromiumCopyOf(address: string): Promise<boolean> {
  if (!(await clipboard.has("image/png")) || !(await clipboard.has("text/html"))) return false;
  for (const item of await clipboard.read()) {
    if (!item.types.includes("text/html")) continue;
    const html = await item.getType("text/html");
    if ((await html.text()).includes(address)) return true;
  }
  return false;
}

const chromiumCopyArrived = Effect.fn("ChatImageClipboard.chromiumCopyArrived")(function* (address: string) {
  const deadline = Date.now() + CHROMIUM_COPY_DEADLINE_MS;
  while (!(yield* Effect.tryPromise(() => holdsChromiumCopyOf(address)))) {
    if (Date.now() >= deadline) return false;
    yield* Effect.sleep(CHROMIUM_COPY_POLL_MS);
  }
  return true;
});

export const keepOnlyCopiedPicture = Effect.fn("ChatImageClipboard.keepOnlyCopiedPicture")(
  function* (session: Session, source: string) {
    const address = attachmentAddress(source);
    if (!address) return false;
    const file = yield* Effect.tryPromise(() => readAttachment(session, address));
    if (!file || !isCopyablePng(file) || !(yield* chromiumCopyArrived(address))) return false;
    yield* Effect.tryPromise(() =>
      clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(file)], { type: "image/png" }) })]),
    );
    return true;
  },
  Effect.catchCause((cause) =>
    Effect.sync(() => {
      logger.warn("A copied chat image kept its link.", { cause: toLogValue(Cause.squash(cause)) });
      return false;
    }),
  ),
);
