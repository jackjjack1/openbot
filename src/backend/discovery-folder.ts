import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sharedAgents = new Set<string>();
const privateAgents = new Set<string>();
let privateRoot: string | undefined;

export function discoveryFolder(agentId: string): string {
  const shared = privateAgents.has(agentId) ? null : sharedFolder(agentId);
  if (shared) {
    sharedAgents.add(agentId);
    return shared;
  }
  privateAgents.add(agentId);
  const folder = join(processRoot(), agentId);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  return folder;
}

function sharedFolder(agentId: string): string | null {
  const uid = process.getuid?.();
  const root = join(tmpdir(), uid === undefined ? "openbot-discovery" : `openbot-discovery-${uid}`);
  const folder = join(root, agentId);
  try {
    if (!ownsFolder(root, uid) || !ownsFolder(folder, uid)) return null;
    return sharedAgents.has(agentId) || readdirSync(folder).length === 0 ? folder : null;
  } catch {
    return null;
  }
}

function ownsFolder(folder: string, uid: number | undefined): boolean {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const found = lstatSync(folder);
  return found.isDirectory() && (uid === undefined || found.uid === uid);
}

function processRoot(): string {
  if (privateRoot) return privateRoot;
  const root = mkdtempSync(join(tmpdir(), "openbot-discovery-"));
  process.once("exit", () => removeFolder(root));
  privateRoot = root;
  return root;
}

function removeFolder(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    return;
  }
}
