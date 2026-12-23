import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { app, BrowserWindow, clipboard, nativeImage, protocol, session } from "electron";
import { keepOnlyCopiedPicture } from "../src/main/chat-image-clipboard";

const argument = (name: string) => {
  const value = process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
};
const outDir = argument("out-dir");
const runId = argument("run-id");

const PAGE = "openbot-app://app/index.html";
const attachmentPrivileges = { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true };
protocol.registerSchemesAsPrivileged([
  { scheme: "openbot-app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: "openbot-attachment", privileges: attachmentPrivileges },
  { scheme: "openbot-remote-attachment", privileges: attachmentPrivileges },
]);

const WIDTH = 4;
const HEIGHT = 2;

function picture(): Electron.NativeImage {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
  for (let index = 0; index < WIDTH * HEIGHT; index++) {
    const left = index % WIDTH < WIDTH / 2;
    pixels.set(left ? [0, 0, 255, 255] : [255, 0, 0, 255], index * 4);
  }
  return nativeImage.createFromBitmap(pixels, { width: WIDTH, height: HEIGHT });
}

function oversizedPng(png: Buffer): Buffer {
  const header = Buffer.from(png);
  header.writeUInt32BE(10_000, 16);
  header.writeUInt32BE(10_000, 20);
  return header;
}

interface CopyResult {
  name: string;
  replaced: boolean;
  requested: string[];
  types: string[];
  html: string | null;
  text: string | null;
  size: { width: number; height: number } | null;
}

interface CopyCase {
  name: string;
  shown: string;
  duringRead?: (window: BrowserWindow) => Promise<unknown>;
}

function failureReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function clipboardState(): Promise<Pick<CopyResult, "types" | "html" | "text" | "size">> {
  const items = await clipboard.read();
  const read = async (type: "image/png" | "text/html" | "text/plain") =>
    items.find((item) => item.types.includes(type))?.getType(type);
  const png = await read("image/png");
  const image = png && nativeImage.createFromBuffer(Buffer.from(await png.arrayBuffer()));
  return {
    types: items.flatMap((item) => item.types),
    html: (await (await read("text/html"))?.text()) ?? null,
    text: (await (await read("text/plain"))?.text()) ?? null,
    size: image && !image.isEmpty() ? image.getSize() : null,
  };
}

async function until(reached: () => Promise<boolean>, what: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!(await reached())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const showPicture = (window: BrowserWindow, source: string) =>
  window.webContents.executeJavaScript(
    `(async () => { const image = document.querySelector("img"); image.src = ${JSON.stringify(source)}; await image.decode(); await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); })()`,
  );

async function main() {
  app.on("window-all-closed", () => undefined);
  await app.whenReady();
  await mkdir(outDir, { recursive: true });
  const image = picture();
  const png = image.toPNG();
  const small = image.resize({ width: WIDTH / 2, height: HEIGHT / 2 }).toPNG();
  const files: Record<string, Buffer | undefined> = {
    png,
    "slow-png": png,
    jpeg: image.toJPEG(95),
    "slow-jpeg": image.toJPEG(95),
    broken: Buffer.concat([png.subarray(0, 33), Buffer.from("not a picture")]),
    huge: oversizedPng(png),
  };
  const requested: string[] = [];
  const slowReads: (() => void)[] = [];
  const serve = async (request: Request) => {
    const url = new URL(request.url);
    const headers = { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" };
    if (url.searchParams.get("preview") === "1") return new Response(new Uint8Array(small), { headers });
    requested.push(request.url);
    const name = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
    if (name.startsWith("slow-"))
      await new Promise<void>((resolve) => {
        slowReads.push(resolve);
      });
    const file = files[name];
    return file ? new Response(new Uint8Array(file), { headers }) : new Response("Not found", { status: 404 });
  };
  session.defaultSession.protocol.handle("openbot-attachment", serve);
  session.defaultSession.protocol.handle("openbot-remote-attachment", serve);
  session.defaultSession.protocol.handle(
    "openbot-app",
    () =>
      new Response(
        '<!doctype html><body style="margin:0"><img crossorigin="anonymous" alt="Picture" width="200" height="200"></body>',
        { headers: { "Content-Type": "text/html" } },
      ),
  );
  const window = new BrowserWindow({ width: 400, height: 400, webPreferences: { sandbox: true } });
  await window.loadURL(PAGE);

  const webPicture = `data:image/png;base64,${png.toString("base64")}`;
  const otherPicture = "openbot-attachment://file/other?preview=1";
  const cases: CopyCase[] = [
    { name: "local", shown: "openbot-attachment://file/png?preview=1" },
    { name: "remote", shown: "openbot-remote-attachment://server-1/png?preview=1&size=640" },
    { name: "jpeg", shown: "openbot-attachment://file/jpeg?preview=1" },
    { name: "huge", shown: "openbot-attachment://file/huge?preview=1" },
    { name: "broken", shown: "openbot-attachment://file/broken?preview=1" },
    { name: "missing", shown: "openbot-attachment://file/missing?preview=1" },
    { name: "web", shown: webPicture },
    {
      name: "chat moved",
      shown: "openbot-remote-attachment://server-1/slow-jpeg?preview=1",
      duringRead: (current) => showPicture(current, otherPicture),
    },
    {
      name: "newer copy",
      shown: "openbot-remote-attachment://server-1/slow-png?preview=1",
      duringRead: () => clipboard.writeText("newer copy"),
    },
  ];
  const results = new Map<string, CopyResult>();
  for (const { name, shown, duringRead } of cases) {
    await showPicture(window, shown);
    await clipboard.writeText(runId);
    requested.length = 0;
    slowReads.length = 0;
    window.webContents.copyImageAt(100, 100);
    const replacing = Effect.runPromise(keepOnlyCopiedPicture(session.defaultSession, shown));
    if (duringRead) {
      await until(() => clipboard.has("image/png"), "the Chromium copy");
      await duringRead(window);
      await until(async () => slowReads.length > 0, "the slow read");
      for (const finish of slowReads) finish();
    }
    const replaced = await replacing;
    await until(async () => (await clipboardState()).text !== runId, `a new clipboard for ${name}`);
    results.set(name, { name, replaced, requested: [...requested], ...(await clipboardState()) });
  }
  await writeFile(join(outDir, "results.json"), `${JSON.stringify([...results.values()], null, 2)}\n`);

  const result = (name: string) => {
    const found = results.get(name);
    assert.ok(found, name);
    return found;
  };
  for (const [name, address] of [
    ["local", "openbot-attachment://file/png"],
    ["remote", "openbot-remote-attachment://server-1/png"],
  ] as const) {
    const copied = result(name);
    assert.equal(copied.replaced, true, `The ${name} picture is copied alone.`);
    assert.deepEqual(copied.requested, [`${address}?open=1`], "The full picture is read as a user action.");
    assert.deepEqual(copied.types, ["image/png"], "Only the picture is on the clipboard.");
    assert.deepEqual(copied.size, { width: WIDTH, height: HEIGHT }, "The full picture is copied, not its preview.");
  }
  for (const name of ["jpeg", "huge", "broken", "missing", "web", "chat moved"]) {
    const kept = result(name);
    const shown = cases.find((item) => item.name === name)?.shown.split("?")[0] ?? "";
    assert.equal(kept.replaced, false, `The Chromium copy stays for ${name}.`);
    assert.ok(kept.types.includes("image/png") && kept.html?.includes(shown), `${name} copies the clicked picture.`);
  }
  assert.deepEqual(result("web").requested, [], "A picture from the web is not read again.");
  assert.equal(result("newer copy").replaced, false, "A late read does not replace a newer copy.");
  assert.equal(result("newer copy").text, "newer copy");
  await writeFile(
    join(outDir, "report.json"),
    `${JSON.stringify({ status: "passed", runId, results: [...results.values()] }, null, 2)}\n`,
  );
}

main().then(
  () => app.exit(0),
  async (error: unknown) => {
    await writeFile(
      join(outDir, "report.json"),
      `${JSON.stringify({ status: "failed", runId, reason: failureReason(error) }, null, 2)}\n`,
    ).catch(() => undefined);
    app.exit(1);
  },
);
