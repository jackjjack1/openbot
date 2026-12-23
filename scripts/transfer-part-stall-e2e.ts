import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeTeamProtocolV2FileControlFrame } from "@openbot/contracts/team-protocol/v2";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Result } from "effect";
import { uploadTransferInParts } from "../src/main/remote-instance-transfer-chunks";
import { RemoteRequestError } from "../src/main/remote-server-errors";
import { RemoteWorkflowError } from "../src/main/remote-service-effects";
import type { TeamWebRtcBridge } from "../src/main/team-webrtc-bridge";
import { TeamFileStalledError, TeamWebRtcFileTransfer } from "../src/main/team-webrtc-file-transfer";

type BridgeEvents = TeamWebRtcBridge extends EventEmitter<infer Events> ? Events : never;

const FILE_BYTES = 3 * 1024 * 1024;
const LAST_DELIVERED_ACK = 1024 * 1024;
const IDLE_MILLISECONDS = 500;
const RESUME_MILLISECONDS = 4_000;

class LinkedBridge extends EventEmitter<BridgeEvents> {
  target: LinkedBridge | null = null;
  drop: (data: string | ArrayBuffer) => boolean = () => false;

  constructor(readonly selfId: string) {
    super();
  }

  readonly send: TeamWebRtcBridge["send"] = (_peerId, channel, data) =>
    Effect.sync(() => {
      if (this.drop(data)) return;
      queueMicrotask(() => this.target?.emit("data", this.selfId, channel, data));
    });

  readonly disconnectPeer: TeamWebRtcBridge["disconnectPeer"] = () => Effect.void;
}

interface SendOutcome {
  milliseconds: number;
  stalled: boolean;
  message: string | null;
}

interface UploadOutcome {
  attempts: number;
  message: string | null;
}

interface StallReport {
  status: "failed" | "passed";
  transferPart: SendOutcome | null;
  chatFile: SendOutcome | null;
  stalledUpload: UploadOutcome | null;
  timedOutUpload: UploadOutcome | null;
  closedUpload: UploadOutcome | null;
  error?: string;
}

const report: StallReport = {
  status: "failed",
  transferPart: null,
  chatFile: null,
  stalledUpload: null,
  timedOutUpload: null,
  closedUpload: null,
};

interface Failure {
  stalled: boolean;
  message: string | null;
}

function failureOf(result: Result.Result<unknown, { readonly cause: unknown }>): Failure {
  const cause = Result.isFailure(result) ? result.failure.cause : null;
  return {
    stalled: cause instanceof TeamFileStalledError,
    message: cause instanceof Error ? cause.message : null,
  };
}

async function timedSend(client: TeamWebRtcFileTransfer, idleMilliseconds: number | undefined): Promise<SendOutcome> {
  const startedAt = Date.now();
  const result = await Effect.runPromise(
    Effect.result(
      client.send("host", {
        name: "upload",
        mimeType: "application/octet-stream",
        bytes: new Uint8Array(randomBytes(FILE_BYTES)),
        idleMilliseconds,
      }),
    ),
  );
  return { milliseconds: Date.now() - startedAt, ...failureOf(result) };
}

async function uploadWith(directory: string, partFailure: () => unknown): Promise<UploadOutcome> {
  const path = join(directory, `${randomBytes(4).toString("hex")}.zip`);
  await writeFile(path, randomBytes(1024));
  let attempts = 0;
  const remote = {
    request: <T>(_serverId: string, _path: string, decoder: (value: unknown) => T) =>
      Effect.sync(() => decoder({ uploadId: "upload", chunkBytes: 8 * 1024 * 1024, received: [] })),
    sendInstanceTransferPart: () =>
      Effect.suspend(() => {
        attempts += 1;
        return Effect.fail(new RemoteWorkflowError({ cause: partFailure() }));
      }),
    readInstanceTransferPart: () => Effect.succeed(new Uint8Array()),
  };
  const result = await Effect.runPromise(Effect.result(uploadTransferInParts(remote, "host", path)));
  return { attempts, message: failureOf(result).message };
}

const directory = await mkdtemp(join(tmpdir(), "openbot-transfer-part-stall-"));
const clientBridge = new LinkedBridge("client");
const hostBridge = new LinkedBridge("host");
clientBridge.target = hostBridge;
hostBridge.target = clientBridge;
hostBridge.drop = (data) => {
  if (typeof data !== "string") return false;
  const frame = decodeTeamProtocolV2FileControlFrame(data);
  return frame.type === "file-ack" && frame.receivedThrough > LAST_DELIVERED_ACK;
};
const client = new TeamWebRtcFileTransfer(clientBridge, join(directory, "client"), RESUME_MILLISECONDS);
const host = new TeamWebRtcFileTransfer(hostBridge, join(directory, "host"), RESUME_MILLISECONDS);
client.setPeerAuthenticated("host", true);
host.setPeerAuthenticated("client", true);

try {
  const chatFile = timedSend(client, undefined);
  report.transferPart = await timedSend(client, IDLE_MILLISECONDS);
  report.chatFile = await chatFile;
  report.stalledUpload = await uploadWith(
    directory,
    () => new TeamFileStalledError(sourceText("error.remote.fileResumeFailed")),
  );
  report.timedOutUpload = await uploadWith(
    directory,
    () => new RemoteRequestError(504, sourceText("error.remote.requestTimeout"), "remote_timeout"),
  );
  report.closedUpload = await uploadWith(directory, () => new Error("The connection closed."));

  const stalledText = sourceText("error.import.transferStalled");
  assert.ok(report.transferPart.stalled, "A transfer part with no new ack must fail as a stall.");
  assert.ok(
    report.transferPart.milliseconds < RESUME_MILLISECONDS,
    "A transfer part must stop at its idle limit, not at the resume window.",
  );
  assert.ok(!report.chatFile.stalled, "A file with no idle limit must keep the resume window.");
  assert.ok(
    report.chatFile.milliseconds >= RESUME_MILLISECONDS,
    "A file with no idle limit must wait for the whole resume window.",
  );
  assert.equal(report.stalledUpload.attempts, 2, "A stalled part must be sent one more time only.");
  assert.equal(report.stalledUpload.message, stalledText, "A stalled upload must show the plain text.");
  assert.equal(report.timedOutUpload.attempts, 2, "A part with no answer must be sent one more time only.");
  assert.equal(report.timedOutUpload.message, stalledText, "A part with no answer must show the plain text.");
  assert.equal(report.closedUpload.attempts, 4, "Other part failures must keep their 3 retries.");
  assert.equal(report.closedUpload.message, "The connection closed.", "Other part failures must keep their text.");
  report.status = "passed";
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${report.error}\n`);
  process.exitCode = 1;
} finally {
  await Effect.runPromise(client.stop());
  await Effect.runPromise(host.stop());
  await rm(directory, { recursive: true, force: true });
  const artifactDirectory = new URL("../.openbot-build/", import.meta.url);
  await mkdir(artifactDirectory, { recursive: true });
  await writeFile(new URL("transfer-part-stall-e2e.json", artifactDirectory), `${JSON.stringify(report, null, 2)}\n`);
}
process.stdout.write(`${JSON.stringify(report)}\n`);
