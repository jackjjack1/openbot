import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { McpServerConfig } from "@openbot/contracts/ipc";
import { decodeMcpManagementState } from "@openbot/contracts/openbot-mcp";
import { Effect } from "effect";
import { manageOpenBotMcp } from "../src/main/mcp-management";
import { OpenBotMcpServer } from "../src/main/openbot-mcp-server";

function unexpected(): never {
  throw new Error("Link management must not call a tool.");
}

async function checkLinkAccess(root: string) {
  const link = { action: "link", peerHostId: "peer", peerName: "Peer" } as const;
  const servers: McpServerConfig[] = [];
  let checks = 0;
  let issue: "ineligible" | "unverified" | null = "ineligible";
  const start = () =>
    new OpenBotMcpServer(root, {
      agents: {
        listAgents: () => [],
        listQueue: unexpected,
        startTask: unexpected,
        sendMessage: unexpected,
        stopTask: unexpected,
        closeTask: unexpected,
        reopenTask: unexpected,
        taskWaitsForPerson: unexpected,
        on: unexpected,
        off: unexpected,
      },
      mailbox: {
        getDelivery: unexpected,
        deliveryForKey: unexpected,
        taskIdForDelivery: unexpected,
        senderMember: unexpected,
        deliveriesForMember: unexpected,
        prepareImportedAttachments: unexpected,
        discardDraft: unexpected,
        resolveAttachment: unexpected,
      },
      turnAnswer: unexpected,
      hostId: () => "own",
      checkLink: (own, peer) =>
        Effect.sync(() => {
          checks++;
          assert.equal(own, "own");
          assert.equal(peer, "peer");
          return issue;
        }),
      linkRequest: () => Effect.die("A link check must not contact the peer"),
      listServers: () => servers,
      savePeer: ({ config }) =>
        Effect.sync(() => {
          servers.push({ ...config, id: "saved" });
          return servers;
        }),
      removeServer: ({ mcpServerId }) =>
        Effect.sync(() => {
          assert.equal(mcpServerId, "saved");
          servers.pop();
          return servers;
        }),
    });
  let server = start();
  try {
    await assert.rejects(manageOpenBotMcp(server, link), /same owner account/);
    issue = "unverified";
    await assert.rejects(manageOpenBotMcp(server, link), /Try again later/);
    await assert.rejects(access(root), { code: "ENOENT" });
    assert.equal(servers.length, 0);
    issue = null;
    const saved = await manageOpenBotMcp(server, link);
    assert.deepEqual(saved.links, [{ hostId: "peer", name: "Peer" }]);
    assert.deepEqual(saved.linkIssues, []);
    assert.equal(servers.length, 1);
    assert.equal(await Effect.runPromise(server.linkAllowed("peer")), true);
    issue = "ineligible";
    await assert.rejects(manageOpenBotMcp(server, link), /same owner account/);
    assert.deepEqual((await manageOpenBotMcp(server, { action: "list" })).linkIssues, [
      { hostId: "peer", reason: "ineligible" },
    ]);
    await Effect.runPromise(server.stop());
    server = start();
    issue = "ineligible";
    const list = { action: "list" } as const;
    assert.equal((await manageOpenBotMcp(server, list, false)).linkIssues, undefined);
    const flagged = decodeMcpManagementState(await manageOpenBotMcp(server, list));
    assert.deepEqual(flagged.linkIssues, [{ hostId: "peer", reason: "ineligible" }]);
    assert.deepEqual(flagged.links, saved.links);
    await Effect.runPromise(server.stop());
    server = start();
    issue = "unverified";
    const unavailable = await manageOpenBotMcp(server, list);
    assert.deepEqual(unavailable.linkIssues, [{ hostId: "peer", reason: "unverified" }]);
    issue = null;
    assert.deepEqual((await manageOpenBotMcp(server, list)).linkIssues, []);
    issue = "unverified";
    const before = checks;
    const removed = await manageOpenBotMcp(server, { action: "unlink", peerHostId: "peer" });
    assert.equal(checks, before);
    assert.deepEqual(removed.links, []);
    assert.equal(servers.length, 0);
    assert.equal(await Effect.runPromise(server.linkAllowed("peer")), false);
  } finally {
    await Effect.runPromise(server.stop());
  }
}

const out = resolve(import.meta.dirname, "../.openbot-build/mcp-link-access-e2e");
await mkdir(out, { recursive: true });
const dir = await mkdtemp(join(out, "run-"));
try {
  await checkLinkAccess(join(dir, "mcp"));
  const result = {
    refusedBeforeWrite: true,
    sameOwnerLinked: true,
    existingLinkFlagged: true,
    outageReported: true,
    unlinkWithoutCheck: true,
  };
  await writeFile(join(out, "report.json"), JSON.stringify(result, null, 2));
  process.stdout.write("MCP link access checks passed.\n");
} finally {
  await rm(dir, { recursive: true, force: true });
}
