import { realpath } from "node:fs/promises";
import { join, win32 } from "node:path";
import { Effect } from "effect";
import { readLogTail } from "./log-tail";

const REFUSAL = /^\[([^\]]+)\] (write ACE check|write ACE grant|deny ACE) failed on (.+?): /u;
const FOLDER_NAME_LENGTH = 32;

export interface SandboxFolders {
  readonly startedAt: number;
  readonly kept: readonly string[];
  readonly added: readonly string[];
}

interface Refusal {
  readonly path: string;
  readonly insideRoot: boolean;
}

export const codexRefusedFolders = Effect.fn("codexRefusedFolders")(function* (
  codexHome: string,
  { startedAt, kept, added }: SandboxFolders,
) {
  const logs = yield* Effect.forEach(logNames(startedAt, Date.now()), (name) =>
    Effect.tryPromise(() => readLogTail(join(codexHome, ".sandbox", name))).pipe(
      Effect.catch(() => Effect.succeed(null)),
    ),
  );
  const refusals = logs.flatMap((lines) => (lines ?? []).flatMap((line) => refusalSince(line, startedAt) ?? []));
  if (refusals.length === 0) return [];
  const roots = (yield* Effect.forEach([...kept, ...added], rootPaths)).flat();
  const refused = new Set(refusals.map((refusal) => refusedRoot(refusal, roots)));
  return added.filter((folder) => refused.has(folder) && !kept.includes(folder));
});

export function sandboxFolderNames(folders: readonly string[]): string {
  const names = folders.map((folder) => win32.basename(folder) || folder.replace(/[\\/]+$/u, "")).join(", ");
  return names.length > FOLDER_NAME_LENGTH ? `${names.slice(0, FOLDER_NAME_LENGTH - 1)}…` : names;
}

function logNames(since: number, now: number): string[] {
  return [...new Set([since, now].map((time) => `sandbox.${new Date(time).toISOString().slice(0, 10)}.log`))];
}

function refusalSince(line: string, since: number): Refusal | null {
  const [, time, operation, path] = REFUSAL.exec(line) ?? [];
  if (!time || !path || !(Date.parse(time) >= since)) return null;
  return { path: comparable(path), insideRoot: operation === "deny ACE" };
}

const rootPaths = (folder: string) =>
  Effect.tryPromise(() => realpath(folder)).pipe(
    Effect.catch(() => Effect.succeed(folder)),
    Effect.map((real) => [...new Set([folder, real])].map((path) => ({ folder, path: comparable(path) }))),
  );

function refusedRoot({ path, insideRoot }: Refusal, roots: readonly { folder: string; path: string }[]) {
  return roots
    .filter((root) => path === root.path || (insideRoot && path.startsWith(`${root.path}\\`)))
    .toSorted((left, right) => right.path.length - left.path.length)[0]?.folder;
}

function comparable(path: string): string {
  return win32
    .normalize(path.replace(/^\\\\\?\\UNC\\/iu, "\\\\").replace(/^\\\\\?\\/u, ""))
    .replace(/\\+$/u, "")
    .toLowerCase();
}
