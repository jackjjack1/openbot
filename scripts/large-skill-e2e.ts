import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AgentSummary } from "@openbot/contracts/ipc";
import { GITHUB_SKILLS_CODECS, GITHUB_SKILLS_ROUTES } from "@openbot/contracts/team-protocol/github-skills-v1";
import { Effect, Exit, Schema } from "effect";
import { zipSync } from "fflate";
import { runLocalSkillTool } from "../src/backend/agent/skill-tools";
import { githubSkillSource } from "../src/main/github-skill-source";
import { LocalSkillLibrary } from "../src/main/local-skill-library";
import { localSkillTools } from "../src/main/local-skill-tools";
import { SkillMarketplaceService } from "../src/main/skill-marketplace-service";
import { inspectArchive } from "../src/main/skill-package";

const MEGABYTE = 1024 * 1024;
const TOO_MANY_FILES = "A skill can contain at most 1000 files.";
const TOO_LARGE = "The expanded skill must be under 50 MB.";
const ROOTS = [".agents/skills", ".claude/skills"];
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

interface CaseReport {
  name: string;
  status: "pass" | "fail";
  milliseconds: number;
  reason?: string;
}
const report: { status: "pass" | "fail"; cases: CaseReport[] } = { status: "fail", cases: [] };

const decodeListedFiles = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ files: Schema.Array(Schema.String), moreFiles: Schema.Number })),
);
const text = (value: string) => new TextEncoder().encode(value);
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function skillFiles(name: string, fileCount: number, totalBytes: number): Record<string, Uint8Array> {
  const size = Math.floor(totalBytes / fileCount);
  return Object.fromEntries([
    ["SKILL.md", text(`---\nname: ${name}\ndescription: Test ${name}.\n---\nUse ${name}.\n`)],
    ...Array.from({ length: fileCount - 1 }, (_, index) => [
      `references/group-${index % 10}/file-${index}.bin`,
      new Uint8Array(randomBytes(size)),
    ]),
  ]);
}

async function writeFiles(folder: string, files: Record<string, Uint8Array>): Promise<void> {
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(folder, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
}

function agent(id: string, workspacePath: string): AgentSummary {
  return {
    id,
    name: id,
    title: "",
    description: "",
    notifications: false,
    provider: "codex",
    model: "gpt-5",
    reasoningEffort: "medium",
    threadId: null,
    workspacePath,
    preview: "",
    updatedAt: null,
    avatarSeed: id,
    avatarHue: null,
    avatarUrl: null,
  };
}

const base = await mkdtemp(join(tmpdir(), "openbot-large-skill-"));
const workspace = join(base, "agent");
await mkdir(workspace);

const repository = new Map<string, Uint8Array>();
const github = githubSkillSource(async (url) => {
  if (url.startsWith("https://api.github.com/repos/acme/skills/commits/"))
    return Response.json({ sha: COMMIT, commit: { committer: { date: "2026-12-01T10:00:00Z" } } });
  if (url.startsWith("https://api.github.com/repos/acme/skills/git/trees/"))
    return Response.json({
      tree: [...repository].map(([path, bytes]) => ({ type: "blob", path, size: bytes.byteLength })),
    });
  const raw = `https://raw.githubusercontent.com/acme/skills/${COMMIT}/`;
  const file = url.startsWith(raw) ? repository.get(url.slice(raw.length)) : undefined;
  return file ? new Response(new Uint8Array(file)) : new Response("Not Found", { status: 404 });
});

function addToRepository(folder: string, files: Record<string, Uint8Array>): void {
  for (const [name, bytes] of Object.entries(files)) repository.set(`${folder}/${name}`, bytes);
}

const agents = [agent("agent", workspace)];
const library = new LocalSkillLibrary(join(base, "library"), () => agents);
const network = () => Effect.die(new Error("This test must not use the marketplace."));
const service = new SkillMarketplaceService(
  { requestAuthorized: network, downloadAuthorized: network, resolveApiUrl: (value) => value },
  () => agents,
  () => Effect.void,
  library,
  github,
);
const tools = localSkillTools(service);
const run = (tool: string, args: unknown) =>
  Effect.runPromiseExit(runLocalSkillTool(tools, "agent", tool, args, (target) => target ?? "agent"));

async function assertInstalled(slug: string, files: Record<string, Uint8Array>): Promise<void> {
  for (const root of ROOTS) {
    const folder = join(workspace, root, slug);
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    assert.equal(entries.filter((entry) => entry.isFile()).length, Object.keys(files).length);
    for (const [name, bytes] of Object.entries(files))
      assert.equal(sha256(await readFile(join(folder, name))), sha256(bytes));
  }
  const installed = await Effect.runPromise(service.listInstalled("agent"));
  assert.equal(installed.find((skill) => skill.slug === slug)?.state, "installed");
}

function assertFailure(exit: Exit.Exit<unknown, unknown>, message: string): void {
  assert.ok(Exit.isFailure(exit));
  assert.ok(String(exit.cause).includes(message), `Expected "${message}".`);
}

async function scenario(name: string, check: () => Promise<void> | void): Promise<void> {
  const started = performance.now();
  const milliseconds = () => Math.round(performance.now() - started);
  try {
    await check();
    report.cases.push({ name, status: "pass", milliseconds: milliseconds() });
  } catch (error) {
    const reason = error instanceof assert.AssertionError ? error.message : "An operation failed.";
    report.cases.push({ name, status: "fail", milliseconds: milliseconds(), reason });
  }
}

try {
  await scenario("a skill with 1,000 files and 49 MB is created, installed and listed", async () => {
    const files = skillFiles("large-skill", 1_000, 49 * MEGABYTE);
    await writeFiles(join(workspace, "drafts/large-skill"), files);
    const created = await run("create_skill", { sourcePath: "drafts/large-skill" });
    assert.ok(Exit.isSuccess(created), String(created));
    await assertInstalled("large-skill", files);
    const [listed] = await Effect.runPromise(library.list());
    assert.equal(listed?.files.length, 1_000);
    assert.equal(listed?.instructions, "Use large-skill.");
  });

  await scenario("an agent reads the first 200 file names and the number of the others", async () => {
    const [saved] = await Effect.runPromise(library.list());
    const read = await run("read_local_skill", { skillId: saved?.id });
    assert.ok(Exit.isSuccess(read));
    const result = decodeListedFiles(JSON.stringify(read.value));
    assert.equal(result.files.length, 200);
    assert.equal(result.moreFiles, 800);
  });

  await scenario("a skill with 1,001 files is refused with the limit", async () => {
    await writeFiles(join(workspace, "drafts/too-many"), skillFiles("too-many", 1_001, MEGABYTE));
    assertFailure(await run("create_skill", { sourcePath: "drafts/too-many" }), TOO_MANY_FILES);
    assert.equal((await Effect.runPromise(library.list())).length, 1);
  });

  await scenario("a skill over 50 MB is refused with the limit", async () => {
    await writeFiles(join(workspace, "drafts/too-large"), skillFiles("too-large", 4, 70 * MEGABYTE));
    assertFailure(await run("create_skill", { sourcePath: "drafts/too-large" }), TOO_LARGE);
    assert.equal((await Effect.runPromise(library.list())).length, 1);
  });

  await scenario("a ZIP over a limit is refused with the limit, and folder entries are not files", () => {
    const names = Array.from({ length: 1_000 }, (_, index) => `folder-${index}/`);
    const folders = Object.fromEntries(names.map((name) => [name, new Uint8Array()]));
    assert.equal(inspectArchive(zipSync({ ...folders, ...skillFiles("folders", 2, 2) })).files.length, 2);
    assert.throws(() => inspectArchive(zipSync(skillFiles("many", 1_001, 1_001))), { message: TOO_MANY_FILES });
    const zeros = { ...skillFiles("zeros", 1, 1), "zeros.bin": new Uint8Array(60 * MEGABYTE) };
    assert.throws(() => inspectArchive(zipSync(zeros)), { message: TOO_LARGE });
  });

  await scenario("a ZIP with a damaged file is not saved", async () => {
    const bundle = zipSync({ ...skillFiles("damaged", 1, 1), "scripts/run.txt": text("run ".repeat(200)) });
    const name = "scripts/run.txt";
    bundle[Buffer.from(bundle).indexOf(name) + name.length] = 0xff;
    assert.ok(Exit.isFailure(await Effect.runPromiseExit(library.createFromBundle(bundle))));
    assert.equal((await Effect.runPromise(library.list())).length, 1);
  });

  await scenario("a GitHub skill with 216 files and 20 MB is previewed and installed", async () => {
    const files = skillFiles("github-large", 216, 20 * MEGABYTE);
    addToRepository("skills/github-large", files);
    const source = await Effect.runPromise(
      service.readGithub("https://github.com/acme/skills/tree/main/skills/github-large"),
    );
    const [skill] = source.skills;
    assert.ok(skill);
    assert.equal(skill.files.length, 200);
    const codec = GITHUB_SKILLS_CODECS.get(GITHUB_SKILLS_ROUTES.read);
    assert.ok(codec);
    codec.response(200, JSON.parse(JSON.stringify(source)));
    await Effect.runPromise(service.install({ agentId: "agent", skillId: skill.id }));
    await assertInstalled("github-large", files);
  });

  await scenario("a GitHub skill with 1,001 files is refused with the limit", async () => {
    addToRepository("skills/github-many", skillFiles("github-many", 1_001, MEGABYTE));
    assertFailure(
      await Effect.runPromiseExit(service.readGithub("https://github.com/acme/skills/tree/main/skills/github-many")),
      TOO_MANY_FILES,
    );
  });
  report.status = report.cases.every((item) => item.status === "pass") ? "pass" : "fail";
} finally {
  await rm(base, { recursive: true, force: true });
  await mkdir(".openbot-build", { recursive: true });
  await writeFile(".openbot-build/large-skill-e2e.json", `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = report.status === "pass" ? 0 : 1;
}
