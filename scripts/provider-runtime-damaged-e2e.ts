import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { ProviderRuntimeSnapshot } from "@openbot/contracts/ipc";
import { Effect, Result } from "effect";
import lockValue from "../native-runtime.lock.json";
import { type CodexCliInfo, chooseInstalledFirst, noteManagedStartFailure, resolveCodexCli } from "../src/backend/cli";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { ProviderRuntimeManager } from "../src/main/provider-runtime-manager";
import { parseAgentRuntimeLock } from "./agent-runtime-lock";

const OUT = resolve(import.meta.dirname, "../.openbot-build/provider-runtime-damaged-e2e");
const WAIT_MS = 20_000;
const VERSION = "999.0.0";
const OLD_SYSTEM_VERSION = "0.160.0";
const HOST = "codex-code-mode-host";
const root = await mkdtemp(join(tmpdir(), "openbot-provider-runtime-damaged-"));

interface Outcome {
  name: string;
  phase: string;
  damaged: boolean;
  downloads: number;
  cli: string;
}

const report: { passed: boolean; outcomes: Outcome[]; error?: string } = { passed: false, outcomes: [] };
const sha256 = (value: Buffer) => createHash("sha256").update(value).digest("hex");

const packageRoot = join(root, "package");
mkdirSync(join(packageRoot, "bin"), { recursive: true });
mkdirSync(join(packageRoot, "codex-path"), { recursive: true });
const good = Buffer.from(`#!/bin/sh\necho "codex-cli ${VERSION}"\n`);
const crashing = Buffer.from("#!/bin/sh\nkill -SEGV $$\n".padEnd(good.length, "#"));
assert.equal(crashing.length, good.length, "the damaged program keeps its size");
writeFileSync(join(packageRoot, "bin", "codex"), good);
await chmod(join(packageRoot, "bin", "codex"), 0o755);
writeFileSync(join(packageRoot, "bin", HOST), "host");
writeFileSync(join(packageRoot, "codex-path", "rg"), "rg");
writeFileSync(join(packageRoot, "codex-package.json"), JSON.stringify({ version: VERSION }));
const archivePath = join(root, "codex.tar.gz");
execFileSync("tar", ["-czf", archivePath, "-C", packageRoot, "bin", "codex-path", "codex-package.json"]);
const archive = readFileSync(archivePath);
const lock = parseAgentRuntimeLock(lockValue);
const license = Buffer.from("Apache License 2.0 (test copy)\n");
const pinnedLock = {
  ...lock,
  codex: {
    ...lock.codex,
    version: VERSION,
    tag: `rust-v${VERSION}`,
    licenseSha256: sha256(license),
    artifacts: {
      ...lock.codex.artifacts,
      "linux-x64": {
        ...lock.codex.artifacts["linux-x64"],
        assetSha256: sha256(archive),
        downloadBytes: archive.length,
        installedBytes: 1_000_000,
      },
    },
  },
};

function installedCodex(version: string): string {
  const executable = join(root, `system-${version}`, "codex");
  mkdirSync(dirname(executable), { recursive: true });
  writeFileSync(executable, `#!/bin/sh\necho "codex-cli ${version}"\n`, { mode: 0o755 });
  writeFileSync(join(dirname(executable), HOST), "host");
  return executable;
}

class Store {
  downloads = 0;
  offline = false;
  readonly folder: string;
  manager: ProviderRuntimeManager;

  constructor(
    readonly name: string,
    readonly systemCandidates: string[] = [],
    readonly prefersInstalled = false,
    readonly runtimeLock = lock,
  ) {
    this.folder = join(root, name);
    this.manager = this.start();
  }

  start(): ProviderRuntimeManager {
    return new ProviderRuntimeManager({
      root: join(this.folder, "store"),
      downloadRoot: join(this.folder, "downloads"),
      platform: "linux",
      architecture: "x64",
      lock: this.runtimeLock,
      isProviderOn: (provider) => provider === "codex",
      prefersInstalledCli: () => this.prefersInstalled,
      availableDiskBytes: async () => Number.MAX_SAFE_INTEGER,
      fetchImpl: async (input) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (this.offline) throw new TypeError("fetch failed");
        if (url.endsWith("/repos/openai/codex/releases/latest")) {
          const name = lock.codex.artifacts["linux-x64"].asset;
          return Response.json({
            tag_name: `rust-v${VERSION}`,
            assets: [{ name, size: archive.length, digest: `sha256:${sha256(archive)}` }],
          });
        }
        if (url.endsWith("/LICENSE")) return new Response(license);
        if (url.endsWith(".tar.gz")) {
          this.downloads += 1;
          return new Response(archive, { headers: { "content-length": String(archive.length) } });
        }
        return new Response("not found", { status: 404 });
      },
    });
  }

  async install(): Promise<void> {
    await runCauseEffect(this.manager.initialize());
    await runCauseEffect(this.manager.checkForUpdates()).catch(() => undefined);
    await runCauseEffect(this.manager.downloadAndWait("codex"));
    assert.equal(this.manager.getStatus().providers.codex.version, VERSION, "the upstream release is installed");
    this.downloads = 0;
  }

  async restart(): Promise<void> {
    await runCauseEffect(this.manager.stop());
    this.manager = this.start();
    await runCauseEffect(this.manager.initialize());
    await runCauseEffect(this.manager.checkForUpdates()).catch(() => undefined);
  }

  program(): string {
    return join(this.folder, "store", "codex", "linux-x64", VERSION, "bin", "codex");
  }

  damage(content = crashing): void {
    const program = this.program();
    const versionRoot = dirname(dirname(program));
    const before = lstatSync(program);
    writeFileSync(program, content);
    utimesSync(program, before.atime, before.mtime);
    const recordPath = join(dirname(versionRoot), `.${VERSION}.verified.json`);
    const record: { files: string[] } = JSON.parse(readFileSync(recordPath, "utf8"));
    record.files = record.files.map((line) => {
      const [path = ""] = line.split("\0");
      const info = lstatSync(join(versionRoot, path), { bigint: true });
      return [path, info.size, info.mtimeNs, info.ctimeNs, info.ino, info.dev].join("\0");
    });
    writeFileSync(recordPath, `${JSON.stringify(record)}\n`);
  }

  async resolveCli(): Promise<string> {
    const found = await runCauseEffect(
      chooseInstalledFirst<CodexCliInfo, unknown>(
        (input) => resolveCodexCli({ systemCandidates: this.systemCandidates, ...input }),
        this.program(),
        true,
        this.prefersInstalled,
      ).pipe(
        Effect.mapError((cause) => ({ cause })),
        Effect.result,
      ),
    );
    const cli = Result.isSuccess(found) ? found.success.cli : null;
    this.manager.setSystemVersion("codex", cli?.source === "system" ? cli.version : null);
    return cli ? `${cli.source} ${cli.version}` : "none";
  }

  async statusEvent(): Promise<void> {
    await runCauseEffect(this.manager.repairDamagedCopies());
    await this.settled();
  }

  async settled(): Promise<void> {
    const busy = (snapshot: ProviderRuntimeSnapshot) =>
      ["downloading", "finishing"].includes(snapshot.providers.codex.phase);
    if (!busy(this.manager.getStatus())) return;
    await new Promise<void>((resolveWait, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: the download did not end.`)), WAIT_MS);
      const listener = (snapshot: ProviderRuntimeSnapshot) => {
        if (busy(snapshot)) return;
        clearTimeout(timer);
        this.manager.off("status", listener);
        resolveWait();
      };
      this.manager.on("status", listener);
    });
  }

  async expect(step: string, expected: Omit<Outcome, "name">): Promise<void> {
    const outcome: Outcome = {
      name: `${this.name}: ${step}`,
      phase: this.manager.getStatus().providers.codex.phase,
      damaged: !readFileSync(this.program()).equals(good),
      downloads: this.downloads,
      cli: await this.resolveCli(),
    };
    report.outcomes.push(outcome);
    assert.deepEqual(outcome, { name: outcome.name, ...expected });
  }
}

const REPAIRED = { phase: "ready", damaged: false, downloads: 1, cli: `managed ${VERSION}` };

async function withStore(store: Store, run: (store: Store) => Promise<void>): Promise<void> {
  try {
    await store.install();
    await run(store);
  } finally {
    await runCauseEffect(store.manager.stop()).catch(() => undefined);
  }
}

try {
  const oldCodex = installedCodex(OLD_SYSTEM_VERSION);
  const sameCodex = installedCodex(VERSION);

  await withStore(new Store("older-installed-codex", [oldCodex]), async (store) => {
    store.damage();
    await store.restart();
    assert.equal(await store.resolveCli(), `system ${OLD_SYSTEM_VERSION}`, "the older Codex runs first");
    await store.statusEvent();
    await store.expect("repaired after a restart", REPAIRED);
    store.damage();
    await store.resolveCli();
    await store.statusEvent();
    await store.expect("one automatic repair per run", {
      phase: "ready",
      damaged: true,
      downloads: 1,
      cli: `system ${OLD_SYSTEM_VERSION}`,
    });
    await store.restart();
    await store.resolveCli();
    await store.statusEvent();
    await store.expect("the next run repairs it again", { ...REPAIRED, downloads: 2 });
  });

  await withStore(new Store("no-installed-codex"), async (store) => {
    store.damage();
    assert.equal(await store.resolveCli(), "none", "no Codex starts");
    store.offline = true;
    await store.statusEvent();
    await store.expect("the download fails offline", {
      phase: "download-error",
      damaged: true,
      downloads: 0,
      cli: "none",
    });
    store.offline = false;
    await runCauseEffect(store.manager.download("codex"));
    await store.settled();
    await store.expect("Retry repairs it", REPAIRED);
  });

  await withStore(new Store("zero-filled", [oldCodex]), async (store) => {
    store.damage(Buffer.alloc(good.length));
    assert.equal(await store.resolveCli(), `system ${OLD_SYSTEM_VERSION}`, "the older Codex runs first");
    await store.statusEvent();
    await store.expect("a program of zeros is repaired", REPAIRED);
  });

  await withStore(new Store("pinned-codex", [oldCodex], false, pinnedLock), async (store) => {
    noteManagedStartFailure(store.program());
    await store.statusEvent();
    await store.expect("a pinned copy that answers stays", { ...REPAIRED, downloads: 0 });
    store.damage();
    await store.resolveCli();
    await store.statusEvent();
    await store.expect("a pinned copy that crashes is repaired", REPAIRED);
  });

  await withStore(new Store("pinned-codex-manifest", [oldCodex], false, pinnedLock), async (store) => {
    writeFileSync(join(dirname(dirname(store.program())), "codex-package.json"), Buffer.alloc(32));
    store.damage();
    await store.resolveCli();
    await store.statusEvent();
    await store.expect("a pinned copy with a manifest of zeros is repaired", REPAIRED);
  });

  await withStore(new Store("release-unknown", [oldCodex]), async (store) => {
    store.damage();
    store.offline = true;
    await store.restart();
    await store.resolveCli();
    await store.statusEvent();
    await store.expect("no try is used offline", {
      phase: "ready",
      damaged: true,
      downloads: 0,
      cli: `system ${OLD_SYSTEM_VERSION}`,
    });
    store.offline = false;
    await store.statusEvent();
    await store.expect("the repair runs when the release is known", REPAIRED);
  });

  await withStore(new Store("fails-after-version-check"), async (store) => {
    noteManagedStartFailure(store.program());
    await store.statusEvent();
    await store.expect("an intact copy is not downloaded", { ...REPAIRED, downloads: 0 });
    noteManagedStartFailure(store.program());
    await runCauseEffect(store.manager.download("codex"));
    await store.settled();
    await store.expect("a download request does not replace an intact copy", { ...REPAIRED, downloads: 0 });
    store.damage();
    noteManagedStartFailure(store.program());
    await store.statusEvent();
    await store.expect("a damaged copy is repaired", REPAIRED);
  });

  await withStore(new Store("prefers-installed-codex", [oldCodex], true), async (store) => {
    store.damage();
    await store.resolveCli();
    await store.statusEvent();
    await store.expect("the chosen Codex stays", {
      phase: "ready",
      damaged: true,
      downloads: 0,
      cli: `system ${OLD_SYSTEM_VERSION}`,
    });
  });

  await withStore(new Store("same-installed-codex", [sameCodex]), async (store) => {
    store.damage();
    await store.resolveCli();
    await store.statusEvent();
    await store.expect("the installed Codex stays", {
      phase: "ready",
      damaged: true,
      downloads: 0,
      cli: `system ${VERSION}`,
    });
  });

  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}

process.stdout.write(
  `provider-runtime-damaged-e2e: ${report.passed ? "passed" : "failed"}, report in ${OUT}/report.json\n`,
);
process.exit(process.exitCode ?? 0);
