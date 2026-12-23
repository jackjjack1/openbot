import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger } from "@openbot/logging";
import { Effect } from "effect";
import { chromium, type Page } from "playwright-core";
import { z } from "zod";
import { runCauseEffect } from "../src/backend/effect-boundary";
import type { RemoteDesktopRuntimePaths } from "../src/main/remote-desktop-runtime-artifact";
import { RemoteScreenGateway } from "../src/main/remote-screen-gateway";
import { SunshineMoonlightRuntime } from "../src/main/sunshine-moonlight-runtime";

declare global {
  interface Window {
    openbotNoPictureE2eReport?: (data: unknown) => void;
    openbotE2eFailPeer?: () => void;
    openbotE2ePeerConfig?: RTCConfiguration;
  }
}

const logger = createOpenBotLogger("remote-desktop-no-picture-e2e");
const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".openbot-build/remote-desktop-no-picture-e2e");
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const browserExecutable = option("browser-executable");
const MARKER = "sunshine-software-encoder";
const NO_PICTURE_TEXT = sourceText("error.remote.noPictureSwitchEncoder");
const TOO_SLOW_TEXT = sourceText("error.remote.streamTooSlowLowerQuality");
const NO_KEY_FRAME_TEXT = "ConnectionTerminated with code -101";
const PEER_FAILED_TEXT = "Changing Peer State to failed";
const UNUSED_PATHS: RemoteDesktopRuntimePaths = {
  sunshine: "/nonexistent/sunshine",
  moonlightWebServer: "/nonexistent/web-server",
  moonlightStreamer: "/nonexistent/streamer",
};
const DISPLAY = { id: "1", label: "Primary display", width: 1920, height: 1080, primary: true };
const streamPage = (stats: string, afterLoad = "") => `<!doctype html><html><head><meta charset="utf-8"><script>
window.RTCPeerConnection = class {
  connectionState = "connected";
  async getStats() { return new Map(${stats}); }
  close() { this.connectionState = "closed"; }
};
const reportMoonlightError = (message) => {
  const sessionId = /\\/sessions\\/([A-Za-z0-9-]+)\\/moonlight/.exec(location.pathname)[1];
  const payload = { source: "openbot-moonlight", type: "viewer-state", sessionId, state: "error", message };
  window.parent.postMessage(payload, "*");
  void fetch("/v1/remote-screen/sessions/" + sessionId + "/viewer-state", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
};
window.openbotE2eFailPeer = () => {
  if (window.openbotE2ePeer.connectionState !== "closed") reportMoonlightError(${JSON.stringify(PEER_FAILED_TEXT)});
};
</script></head><body><script>addEventListener("load", () => {
  window.openbotE2ePeer = new RTCPeerConnection();
  ${afterLoad}
});</script></body></html>`;
const STREAM_WITHOUT_FRAMES = streamPage('[["video", { type: "inbound-rtp", kind: "video", framesDecoded: 0 }]]');
const STREAM_WITHOUT_VIDEO = streamPage("[]");
const STREAM_ENDED_WITHOUT_KEY_FRAME = streamPage("[]", `reportMoonlightError(${JSON.stringify(NO_KEY_FRAME_TEXT)});`);

const TCP_RELAYS = ["turn:relay.test:3478?transport=tcp", "turns:relay.test:443?transport=tcp"];
const UDP_RELAYS = ["turn:relay.test:3478?transport=udp"];
const relayPage = (
  relays: string[],
  udpVideo: string,
  tcpVideo: string,
  tcpError = "",
) => `<!doctype html><html><head><script>
window.RTCPeerConnection = class {
  connectionState = "connected";
  constructor(config) {
    window.openbotE2ePeerConfig = config;
    if (${JSON.stringify(tcpError)} && config.iceTransportPolicy === "relay") this.connectionState = "new";
  }
  async getStats() {
    const video = window.openbotE2ePeerConfig.iceTransportPolicy === "relay" ? ${tcpVideo} : ${udpVideo};
    return new Map(video ? [["video", { type: "inbound-rtp", kind: "video", ...video }]] : []);
  }
  close() { this.connectionState = "closed"; }
};
</script></head><body><script>addEventListener("load", () => {
  new RTCPeerConnection({ iceServers: [{ urls: "stun:relay.test:3478" }, { urls: ${JSON.stringify(relays)}, username: "u", credential: "c" }], iceTransportPolicy: "all" });
  const sessionId = /\\/sessions\\/([A-Za-z0-9-]+)\\/moonlight/.exec(location.pathname)[1];
  const failed = ${JSON.stringify(tcpError)} && window.openbotE2ePeerConfig.iceTransportPolicy === "relay";
  const payload = { source: "openbot-moonlight", type: "viewer-state", sessionId, ...(failed ? { state: "error", message: ${JSON.stringify(tcpError)} } : { state: "connected", transport: "p2p" }) };
  window.parent.postMessage(payload, "*");
  void fetch("/v1/remote-screen/sessions/" + sessionId + "/viewer-state", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
});</script></body></html>`;
const ALL_RELAYS = [...UDP_RELAYS, ...TCP_RELAYS];
const NOT_CONNECTED_TEXT = "Failed to establish the required WebRTC connection.";
const NOT_PAIRED_TEXT = "Host is not paired";
const PICTURE = "{ framesDecoded: 40, packetsReceived: 400, packetsLost: 0 }";
const LOST_VIDEO = "{ framesDecoded: 3, packetsReceived: 210, packetsLost: 3600 }";
const SLOW_VIDEO = "{ framesDecoded: 0, packetsReceived: 500, packetsLost: 5 }";

const viewerReportSchema = z.object({
  source: z.literal("openbot-moonlight"),
  type: z.literal("viewer-state"),
  state: z.string(),
  transport: z.string().optional(),
  message: z.string().optional(),
  noPicture: z.boolean().optional(),
});
type ViewerReport = z.infer<typeof viewerReportSchema>;

function listen(server: Server): Promise<number> {
  return new Promise((resolveListen) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolveListen(typeof address === "object" && address !== null ? address.port : 0);
    }),
  );
}

function createRuntime(platform: "win32" | "linux", stateDirectory: string) {
  return new SunshineMoonlightRuntime({
    paths: UNUSED_PATHS,
    stateDirectory,
    platform,
    credentials: { username: "openbot-e2e", password: "openbot-local-e2e-only" },
    getDisplays: () => [DISPLAY],
    getIceServers: () => Effect.succeed([]),
    allocateSunshineBasePort: () => Effect.succeed(47_990),
    allocateMoonlightPort: () => Effect.succeed(48_990),
    allocateWebRtcPortRange: () => Effect.succeed({ min: 49_000, max: 49_010 }),
    spawnProcess: () => {
      throw new Error("The E2E test does not start Sunshine.");
    },
  });
}

async function startHost(platform: "win32" | "linux", sessionCount: number, stream = STREAM_WITHOUT_FRAMES) {
  const moonlight = createServer((request, response) => {
    if ((request.url ?? "").startsWith("/stream.html")) {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(stream);
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const moonlightPort = await listen(moonlight);
  const stateDirectory = await mkdtemp(join(tmpdir(), `openbot-no-picture-e2e-${platform}-`));
  const runtime = createRuntime(platform, stateDirectory);
  const gateway = new RemoteScreenGateway({
    platform,
    unattended: false,
    sessionEnvironment: { DISPLAY: ":0" },
    runtimePaths: UNUSED_PATHS,
    runtimeStateDirectory: stateDirectory,
    getRuntimeCredentials: () => Effect.succeed({ username: "openbot-e2e", password: "openbot-local-e2e-only" }),
    getDisplays: () => [DISPLAY],
    getIceServers: () => Effect.succeed([]),
    createRuntime: () => ({
      start: () =>
        Effect.succeed({
          authHeader: "x-openbot-e2e",
          baseUrl: `http://127.0.0.1:${moonlightPort}`,
          hostId: 1,
          hostIds: [1, 2, 3, 4],
          desktopAppId: 1,
          displays: [DISPLAY],
          selectedDisplayId: DISPLAY.id,
        }),
      selectDisplay: () => Effect.void,
      stop: () => Effect.void,
      canSwitchToSoftwareEncoder: () => runtime.canSwitchToSoftwareEncoder(),
      noPictureReceived: runtime.noPictureReceived,
    }),
  });
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (!gateway.handlesHttp(url)) {
      response.writeHead(404);
      response.end();
      return;
    }
    void runCauseEffect(gateway.handleHttp(request, response, url));
  });
  const origin = `http://127.0.0.1:${await listen(server)}`;
  const viewerUrls: string[] = [];
  for (let index = 0; index < sessionCount; index += 1) {
    const session = await runCauseEffect(
      gateway.createSession({
        serverId: `no-picture-e2e-${platform}`,
        memberId: `no-picture-e2e-member-${index + 1}`,
        teamSessionId: `no-picture-e2e-team-session-${index + 1}`,
        teamSessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        publicHttpBaseUrl: origin,
      }),
    );
    viewerUrls.push(`${session.viewerUrl}#${session.viewerGrant}`);
  }
  const close = async () => {
    await runCauseEffect(gateway.stop());
    server.close();
    moonlight.close();
  };
  return { runtime, stateDirectory, viewerUrls, close };
}

async function markerUntil(stateDirectory: string): Promise<number | null> {
  return readFile(join(stateDirectory, MARKER), "utf8").then(Number, () => null);
}

async function sunshineEncoderLines(runtime: SunshineMoonlightRuntime, stateDirectory: string): Promise<string[]> {
  await Effect.runPromise(Effect.exit(runtime.start()));
  await Effect.runPromise(Effect.exit(runtime.stop()));
  const config = await readFile(join(stateDirectory, "sunshine.conf"), "utf8");
  return config.split("\n").filter((line) => line.startsWith("encoder"));
}

const browser = await chromium.launch(
  browserExecutable ? { executablePath: browserExecutable } : { channel: "chrome" },
);

const isError = (report: ViewerReport | undefined) => report?.state === "error";
const isNoPicture = (report: ViewerReport | undefined) => isError(report) && report?.noPicture === true;

async function watchUntilError(
  viewerUrl: string,
  accept = isError,
  elapsedMs = 61_000,
  afterReport?: (page: Page, reports: ViewerReport[], reported: EventEmitter) => Promise<void>,
): Promise<ViewerReport> {
  const page = await browser.newPage();
  try {
    await page.clock.install();
    const errorReport = Promise.withResolvers<ViewerReport>();
    const reports: ViewerReport[] = [];
    const reported = new EventEmitter();
    await page.exposeBinding("openbotNoPictureE2eReport", (_source, data: unknown) => {
      const report = viewerReportSchema.safeParse(data);
      if (!report.success) return;
      reports.push(report.data);
      reported.emit("report");
      if (accept(report.data)) errorReport.resolve(report.data);
    });
    await page.addInitScript(() => {
      addEventListener("message", (event) => window.openbotNoPictureE2eReport?.(event.data));
    });
    const hostHandledError = page.waitForResponse(
      (response) =>
        response.url().endsWith("/viewer-state") &&
        response.request().method() === "POST" &&
        accept(viewerReportSchema.safeParse(response.request().postDataJSON()).data),
      { timeout: 120_000 },
    );
    await page.goto(viewerUrl);
    await page.waitForURL(/\/moonlight\/stream\.html/);
    await page.waitForLoadState("load");
    await page.clock.fastForward(elapsedMs);
    const [report, response] = await Promise.all([errorReport.promise, hostHandledError]);
    assert.equal(response.status(), 204);
    await afterReport?.(page, reports, reported);
    return report;
  } finally {
    await page.close();
  }
}

async function keepsNoPictureAfterPeerFails(page: Page, reports: ViewerReport[], reported: EventEmitter) {
  await page.evaluate(() => {
    window.openbotE2eFailPeer?.();
    window.postMessage({ source: "openbot-moonlight", type: "viewer-state", state: "connecting" }, "*");
  });
  const lastErrorIsNoPicture = () =>
    reports.some((report) => report.state === "connecting") && isNoPicture(reports.filter(isError).at(-1));
  while (!lastErrorIsNoPicture()) await once(reported, "report", { signal: AbortSignal.timeout(20_000) });
}

interface RelayRun {
  loads: number;
  config: RTCConfiguration | undefined;
  reports: ViewerReport[];
}

interface RelayStep {
  forwardMs: number;
  reportCount: number;
}

async function watchRelay(
  stream: string,
  steps: RelayStep[],
  platform: "win32" | "linux" = "linux",
): Promise<RelayRun> {
  const host = await startHost(platform, 1, stream);
  const page = await browser.newPage();
  try {
    await page.clock.install();
    const reports: ViewerReport[] = [];
    let loads = 0;
    page.on("load", () => {
      if (page.url().includes("/moonlight/stream.html")) loads += 1;
    });
    await page.exposeBinding("openbotNoPictureE2eReport", (_source, data: unknown) => {
      const report = viewerReportSchema.safeParse(data);
      if (report.success) reports.push(report.data);
    });
    await page.addInitScript(() => {
      addEventListener("message", (event) => window.openbotNoPictureE2eReport?.(event.data));
    });
    const settled = async (count: number) => {
      const deadline = AbortSignal.timeout(20_000);
      while (reports.length < count) {
        deadline.throwIfAborted();
        await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(resolveFrame))).catch(() => null);
      }
    };
    await page.goto(host.viewerUrls[0] ?? "");
    await page.waitForURL(/\/moonlight\/stream\.html/);
    await settled(2);
    for (const { forwardMs, reportCount } of steps) {
      await page.clock.fastForward(forwardMs);
      await settled(reportCount);
    }
    await page.waitForLoadState("load");
    return { loads, reports, config: await page.evaluate(() => window.openbotE2ePeerConfig) };
  } finally {
    await page.close();
    await host.close();
    await rm(host.stateDirectory, { force: true, recursive: true });
  }
}

const states = (run: RelayRun) => run.reports.map((report) => report.state);

async function checkRelayRoutes() {
  const [
    switched,
    noVideo,
    tcpFails,
    slow,
    noTcpRelay,
    windows,
    lateSwitch,
    tcpUnreachable,
    notPaired,
    windowsRelayFails,
    windowsLossy,
  ] = await Promise.all([
    watchRelay(relayPage(ALL_RELAYS, LOST_VIDEO, PICTURE), [{ forwardMs: 13_000, reportCount: 6 }]),
    watchRelay(relayPage(ALL_RELAYS, "null", PICTURE), [{ forwardMs: 13_000, reportCount: 5 }]),
    watchRelay(relayPage(ALL_RELAYS, "null", "null"), [
      { forwardMs: 13_000, reportCount: 4 },
      { forwardMs: 45_000, reportCount: 5 },
    ]),
    watchRelay(relayPage(ALL_RELAYS, SLOW_VIDEO, PICTURE), [{ forwardMs: 51_000, reportCount: 3 }]),
    watchRelay(relayPage(UDP_RELAYS, SLOW_VIDEO, PICTURE), [{ forwardMs: 51_000, reportCount: 3 }]),
    watchRelay(
      relayPage(ALL_RELAYS, "null", "null"),
      [
        { forwardMs: 13_000, reportCount: 4 },
        { forwardMs: 29_000, reportCount: 5 },
      ],
      "win32",
    ),
    watchRelay(
      relayPage(ALL_RELAYS, "null", "null"),
      [
        { forwardMs: 60_000, reportCount: 4 },
        { forwardMs: 20_000, reportCount: 4 },
      ],
      "win32",
    ),
    watchRelay(relayPage(ALL_RELAYS, "null", "null", NOT_CONNECTED_TEXT), [{ forwardMs: 13_000, reportCount: 4 }]),
    watchRelay(relayPage(ALL_RELAYS, "null", "null", NOT_PAIRED_TEXT), [
      { forwardMs: 13_000, reportCount: 3 },
      { forwardMs: 5_000, reportCount: 3 },
    ]),
    watchRelay(
      relayPage(ALL_RELAYS, "null", "null", NOT_CONNECTED_TEXT),
      [{ forwardMs: 13_000, reportCount: 4 }],
      "win32",
    ),
    watchRelay(
      relayPage(ALL_RELAYS, LOST_VIDEO, "null", NOT_CONNECTED_TEXT),
      [{ forwardMs: 13_000, reportCount: 5 }],
      "win32",
    ),
  ]);
  for (const run of [switched, noVideo]) {
    assert.equal(run.loads, 2, "The viewer connects again one time.");
    assert.equal(run.config?.iceTransportPolicy, "relay");
    assert.deepEqual(run.config?.iceServers, [{ urls: TCP_RELAYS, username: "u", credential: "c" }]);
    assert.equal(run.reports.at(-1)?.state, "connected");
    assert.equal(run.reports.at(-1)?.transport, "p2p");
  }
  assert.deepEqual(states(noVideo), ["connected", "connecting", "connected", "connecting", "connected"]);
  assert.equal(tcpFails.loads, 2);
  assert.deepEqual(states(tcpFails), ["connected", "connecting", "connected", "connecting", "error"]);
  assert.equal(tcpFails.reports.at(-1)?.message, TOO_SLOW_TEXT);
  for (const run of [slow, noTcpRelay]) {
    assert.equal(run.loads, 1);
    assert.equal(run.config?.iceTransportPolicy, "all");
    assert.deepEqual(states(run), ["connected", "connecting", "error"]);
    assert.equal(run.reports.at(-1)?.message, TOO_SLOW_TEXT);
  }
  assert.equal(windows.loads, 2);
  assert.equal(windows.reports.at(-1)?.noPicture, true);
  assert.equal(windows.reports.at(-1)?.message, NO_PICTURE_TEXT);
  assert.equal(lateSwitch.loads, 2);
  assert.equal(lateSwitch.reports.at(-1)?.state, "connecting", "A late change gives the TCP relay time to connect.");
  assert.equal(tcpUnreachable.reports.at(-1)?.message, TOO_SLOW_TEXT);
  assert.equal(notPaired.reports.at(-1)?.message, NOT_PAIRED_TEXT, "Another error keeps its own text.");
  assert.equal(windowsRelayFails.reports.at(-1)?.noPicture, true, "The next connection uses the software encoder.");
  assert.equal(windowsRelayFails.reports.at(-1)?.message, NO_PICTURE_TEXT);
  assert.equal(windowsLossy.reports.at(-1)?.noPicture, undefined, "An encoder that sent a frame stays in use.");
  assert.equal(windowsLossy.reports.at(-1)?.message, TOO_SLOW_TEXT);
  return {
    windowsRelayFails,
    windowsLossy,
    switched,
    noVideo,
    tcpFails,
    slow,
    noTcpRelay,
    windows,
    lateSwitch,
    tcpUnreachable,
    notPaired,
  };
}

await mkdir(OUT, { recursive: true });
const [windowsHost, linuxHost, sharedWindowsHost, noVideoHost, noKeyFrameHost, linuxNoKeyFrameHost] = await Promise.all(
  [
    startHost("win32", 1),
    startHost("linux", 1),
    startHost("win32", 2),
    startHost("win32", 1, STREAM_WITHOUT_VIDEO),
    startHost("win32", 1, STREAM_ENDED_WITHOUT_KEY_FRAME),
    startHost("linux", 1, STREAM_ENDED_WITHOUT_KEY_FRAME),
  ],
);
const hosts = [windowsHost, linuxHost, sharedWindowsHost, noVideoHost, noKeyFrameHost, linuxNoKeyFrameHost];
try {
  const [windowsReport, linuxReport, noVideoReport, noKeyFrameReport, linuxNoKeyFrameReport, ...sharedReports] =
    await Promise.all([
      watchUntilError(windowsHost.viewerUrls[0] ?? ""),
      watchUntilError(linuxHost.viewerUrls[0] ?? ""),
      watchUntilError(noVideoHost.viewerUrls[0] ?? "", isError, 45_000, keepsNoPictureAfterPeerFails),
      watchUntilError(noKeyFrameHost.viewerUrls[0] ?? "", isNoPicture, 0, keepsNoPictureAfterPeerFails),
      watchUntilError(linuxNoKeyFrameHost.viewerUrls[0] ?? ""),
      ...sharedWindowsHost.viewerUrls.map((viewerUrl) => watchUntilError(viewerUrl)),
    ]);

  assert.equal(windowsReport.noPicture, true);
  assert.equal(windowsReport.message, NO_PICTURE_TEXT);
  const windowsUntil = await markerUntil(windowsHost.stateDirectory);
  assert.ok(windowsUntil !== null && windowsUntil > Date.now(), "The Windows host saves the software encoder choice.");
  const windowsEncoder = await sunshineEncoderLines(windowsHost.runtime, windowsHost.stateDirectory);
  assert.deepEqual(windowsEncoder, ["encoder = software"]);
  assert.equal(windowsHost.runtime.canSwitchToSoftwareEncoder(), false);

  await writeFile(join(windowsHost.stateDirectory, MARKER), String(Date.now() - 1));
  const expiredEncoder = await sunshineEncoderLines(windowsHost.runtime, windowsHost.stateDirectory);
  assert.deepEqual(expiredEncoder, []);
  assert.equal(await markerUntil(windowsHost.stateDirectory), null);

  assert.equal(linuxReport.message, TOO_SLOW_TEXT);
  assert.equal(linuxReport.noPicture, undefined);
  assert.equal(await markerUntil(linuxHost.stateDirectory), null);

  assert.equal(sharedReports.length, 2);
  for (const sharedReport of sharedReports) {
    assert.equal(sharedReport.message, TOO_SLOW_TEXT);
    assert.equal(sharedReport.noPicture, undefined);
  }
  assert.equal(await markerUntil(sharedWindowsHost.stateDirectory), null);

  assert.equal(noVideoReport.noPicture, true);
  assert.equal(noVideoReport.message, NO_PICTURE_TEXT);
  assert.ok(((await markerUntil(noVideoHost.stateDirectory)) ?? 0) > Date.now());

  assert.equal(noKeyFrameReport.message, NO_PICTURE_TEXT);
  const noKeyFrameUntil = await markerUntil(noKeyFrameHost.stateDirectory);
  assert.ok(
    noKeyFrameUntil !== null && noKeyFrameUntil > Date.now(),
    "The marker is saved before the viewer shows the text.",
  );

  assert.equal(linuxNoKeyFrameReport.message, NO_KEY_FRAME_TEXT);
  assert.equal(linuxNoKeyFrameReport.noPicture, undefined);
  assert.equal(await markerUntil(linuxNoKeyFrameHost.stateDirectory), null);

  const report = {
    relayRoutes: await checkRelayRoutes(),
    windows: { viewerReport: windowsReport, softwareEncoderUntil: windowsUntil, sunshineEncoder: windowsEncoder },
    windowsAfterExpiry: { sunshineEncoder: expiredEncoder },
    linux: { viewerReport: linuxReport },
    windowsWithTwoSessions: { viewerReports: sharedReports },
    windowsWithoutVideo: { viewerReport: noVideoReport },
    windowsEndedWithoutKeyFrame: { viewerReport: noKeyFrameReport, softwareEncoderUntil: noKeyFrameUntil },
    linuxEndedWithoutKeyFrame: { viewerReport: linuxNoKeyFrameReport },
  };
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  logger.info("Remote desktop no-picture E2E passed.", { report: join(OUT, "report.json") });
} finally {
  await browser.close();
  for (const host of hosts) {
    await host.close();
    await rm(host.stateDirectory, { force: true, recursive: true });
  }
}
