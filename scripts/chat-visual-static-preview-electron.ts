import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { Effect } from "effect";
import { app, screen } from "electron";
import { ChatVisualPreviewer } from "../src/main/chat-visual-preview";
import { argument } from "./electron-fixture";

const outDir = argument("out-dir");
const runId = argument("run-id");

const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const BUILT_HEIGHT = 320;
const ROW_HEIGHT = 20;
const CELL_WIDTH = 100;

function oneRowPage(cells: number): string {
  const cell = `<span style="flex:none;width:${CELL_WIDTH}px;height:${ROW_HEIGHT}px"></span>`;
  return `<!doctype html><html><body style="margin:0">
<main style="display:flex;flex-wrap:wrap">${cell.repeat(cells)}</main>
</body></html>`;
}

interface WideResult {
  width: number;
  displayWidth: number;
  contentHeight: number;
  imageWidth: number;
  screenshot: string;
}

interface ModeResult {
  staticPage: boolean;
  contentHeight: number;
  console: string[];
  pictureRequests: number;
  screenshot: string;
}

function pageHtml(port: number): string {
  return `<!doctype html><html><body>
<p>Written in the page markup.</p>
<img alt="Local picture" width="40" height="40" src="http://127.0.0.1:${port}/picture.png">
<div id="tabs"></div>
<script>
const panel = document.createElement("div");
panel.style.height = "${BUILT_HEIGHT}px";
panel.textContent = "Built by the page script.";
document.getElementById("tabs").append(panel);
</script></body></html>`;
}

function pngWidth(imageUrl: string): number {
  return Buffer.from(imageUrl.split(",", 2)[1] ?? "", "base64").readUInt32BE(16);
}

function failureReason(error: unknown): string {
  if (error && typeof error === "object" && "reason" in error && typeof error.reason === "string") return error.reason;
  return error instanceof Error ? error.message : String(error);
}

async function main() {
  app.on("window-all-closed", () => undefined);
  await app.whenReady();
  await mkdir(outDir, { recursive: true });
  let pictureRequests = 0;
  const server = createServer((_request, response) => {
    pictureRequests += 1;
    response.writeHead(200, { "Content-Type": "image/png" });
    response.end(PICTURE);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The picture server has no port.");
  const { port } = address;
  const previewer = new ChatVisualPreviewer();
  const results: ModeResult[] = [];
  let wide: WideResult | undefined;
  try {
    for (const staticPage of [false, true]) {
      pictureRequests = 0;
      const capture = await Effect.runPromise(
        previewer.capture({ html: pageHtml(port), width: 480, appearance: "dark", staticPage }),
      );
      const screenshot = join(outDir, `${staticPage ? "static" : "run"}.png`);
      await writeFile(screenshot, Buffer.from(capture.imageUrl.split(",", 2)[1] ?? "", "base64"));
      results.push({
        staticPage,
        contentHeight: capture.contentHeight,
        console: capture.console,
        pictureRequests,
        screenshot,
      });
    }
    const displayWidth = screen.getPrimaryDisplay().workAreaSize.width;
    const cells = Math.ceil(displayWidth / CELL_WIDTH) + 2;
    const width = cells * CELL_WIDTH;
    const capture = await Effect.runPromise(
      previewer.capture({ html: oneRowPage(cells), width, appearance: "light", staticPage: false }),
    );
    const screenshot = join(outDir, "wider-than-display.png");
    await writeFile(screenshot, Buffer.from(capture.imageUrl.split(",", 2)[1] ?? "", "base64"));
    wide = {
      width,
      displayWidth,
      contentHeight: capture.contentHeight,
      imageWidth: pngWidth(capture.imageUrl),
      screenshot,
    };
  } finally {
    server.close();
  }
  const [run, still] = results;
  assert.ok(run && still);
  assert.ok(run.pictureRequests > 0, "The page that runs loads the local picture.");
  assert.ok(run.contentHeight >= BUILT_HEIGHT, "The page that runs draws the part that its script builds.");
  assert.equal(still.pictureRequests, 0, "The static page loads no picture.");
  assert.ok(still.contentHeight < BUILT_HEIGHT, "The static page does not run its script.");
  assert.ok(wide);
  assert.ok(wide.contentHeight < ROW_HEIGHT * 2, "A page wider than the display is measured at the requested width.");
  assert.ok(wide.imageWidth >= wide.width, "A page wider than the display is captured at the requested width.");
  await writeFile(
    join(outDir, "report.json"),
    `${JSON.stringify({ status: "passed", runId, results, wide }, null, 2)}\n`,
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
