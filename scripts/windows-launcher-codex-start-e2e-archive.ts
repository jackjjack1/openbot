import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { Effect } from "effect";
import { assertSafeArchive, extractArchive, listArchive, tarExecutable } from "../src/main/provider-runtime-archive";
import type { ProviderRuntimeFailure } from "../src/main/provider-runtime-effects";

const execFileAsync = promisify(execFile);
const RUNTIME_BYTES = 20 * 1024 * 1024;
const WRONG_ROOT = "The archive has a wrong root.";
const ARCHIVE_FOLDERS = { plain: "user", nonAscii: "ผู้ใช้ Użytkownik Ąę" };

export interface ArchiveRun {
  names: string[];
  sameBytes: boolean;
  wrongRootRefused: boolean;
  truncatedError: string;
  missingError: string;
  pathArgumentError: string | null;
}

export interface ArchiveReport {
  plain: ArchiveRun;
  nonAscii: ArchiveRun;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function failureText(effect: Effect.Effect<unknown, ProviderRuntimeFailure>): Promise<string> {
  return Effect.runPromise(Effect.flip(effect)).then((failure) => String(failure.cause));
}

async function runArchive(folder: string): Promise<ArchiveRun> {
  const source = join(folder, "source");
  const destination = join(folder, "staging");
  const archive = join(folder, "codex.partial");
  const truncated = join(folder, "truncated.partial");
  const runtime = randomBytes(RUNTIME_BYTES);
  await mkdir(join(source, "bin"), { recursive: true });
  await mkdir(destination, { recursive: true });
  await writeFile(join(source, "bin", "codex.exe"), runtime);
  const packed = await execFileAsync(tarExecutable(), ["-czf", "-", "bin"], {
    cwd: source,
    encoding: "buffer",
    maxBuffer: RUNTIME_BYTES * 2,
  });
  await writeFile(archive, packed.stdout);
  await writeFile(truncated, packed.stdout.subarray(0, packed.stdout.length / 2));

  const listing = await Effect.runPromise(listArchive(archive));
  await Effect.runPromise(assertSafeArchive(archive, ["bin"], WRONG_ROOT));
  await Effect.runPromise(extractArchive(archive, destination));
  return {
    names: listing.split(/\r?\n/u).filter(Boolean).sort(),
    sameBytes: sha256(await readFile(join(destination, "bin", "codex.exe"))) === sha256(runtime),
    wrongRootRefused: (await failureText(assertSafeArchive(archive, ["other"], WRONG_ROOT))).includes(WRONG_ROOT),
    truncatedError: await failureText(assertSafeArchive(truncated, ["bin"], WRONG_ROOT)),
    missingError: await failureText(listArchive(join(folder, "missing.partial"))),
    pathArgumentError: await execFileAsync(tarExecutable(), ["-tzf", archive]).then(
      () => null,
      (error: unknown) => String(error),
    ),
  };
}

export async function runRuntimeArchives(workDir: string): Promise<ArchiveReport> {
  return {
    plain: await runArchive(join(workDir, ARCHIVE_FOLDERS.plain)),
    nonAscii: await runArchive(join(workDir, ARCHIVE_FOLDERS.nonAscii)),
  };
}
