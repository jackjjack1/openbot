import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  type BlockStatement,
  type ClassBody,
  type ObjectExpression,
  type Program,
  parseSync,
  type StaticBlock,
  type SwitchStatement,
  type TSModuleBlock,
  Visitor,
} from "oxc-parser";
import fixPullRequestData from "./norbiai-review-case-prs.json";
import { type ReviewCase, reviewCases } from "./norbiai-review-cases";
import { git, makeClaudeStream, readObjectArray, reviewFixture } from "./norbiai-review-e2e";

const root = resolve(import.meta.dirname, "..");
const out = join(root, ".openbot-build");
const runner = "scripts/norbiai-review.ts";
const profile = ".github/norbiai-review-prompt.md";
const options = process.argv.slice(2);
const live = options.includes("--live");
const selection = options.find((arg) => arg.startsWith("--case="))?.slice(7);
const revision = options.find((arg) => arg.startsWith("--reviewer="))?.slice(11);
const samples = reviewCases.filter(({ pr }) => !selection || String(pr) === selection);
const source = (...args: string[]) => git(root, args);
const blob = (ref: string, file: string) => execFileSync("git", ["show", `${ref}:${file}`], { cwd: root });
const unitLimit = 150;
type Variant = "before" | "after";
type ReviewerFiles = ReadonlyMap<string, Buffer>;
type Span = { start: number; end: number };
type Scope = Program | BlockStatement | StaticBlock | ClassBody | TSModuleBlock | SwitchStatement | ObjectExpression;

const fixPullRequests = new Map(Object.entries(fixPullRequestData));

function fixPullRequest({ pr }: ReviewCase) {
  const fix = fixPullRequests.get(String(pr));
  assert(fix, `Missing the title and body of #${pr}.`);
  return fix;
}

function describesBug(sample: ReviewCase, text: string) {
  return sample.trigger.test(text) && sample.failure.test(text);
}

function units(scope: Scope): Span[] {
  if (scope.type === "SwitchStatement") return scope.cases;
  if (scope.type === "ObjectExpression") return scope.properties;
  return scope.body;
}

function addedUnit(sample: ReviewCase, text: string) {
  const { program, errors } = parseSync(sample.file, text);
  assert.equal(errors.length, 0, `#${sample.pr} does not parse.`);
  const lineStarts = [0, ...[...text.matchAll(/\n/g)].map((match) => match.index + 1)];
  const lineAt = (offset: number) => lineStarts.findLastIndex((start) => start <= offset) + 1;
  const scopes: Scope[] = [];
  const add = (scope: Scope) => scopes.push(scope);
  new Visitor({
    BlockStatement: add,
    StaticBlock: add,
    ClassBody: add,
    TSModuleBlock: add,
    SwitchStatement: add,
    ObjectExpression: add,
  }).visit(program);
  const within = (scope: Scope): [number, number] => {
    const hits = units(scope).filter(
      (unit) => lineAt(unit.start) <= sample.lines[1] && lineAt(unit.end) >= sample.lines[0],
    );
    const [first, last] = [hits[0], hits.at(-1)];
    assert(first && last, `#${sample.pr} has no code unit at its target lines.`);
    const span: [number, number] = [lineAt(first.start), lineAt(last.end)];
    if (hits.length > 1 || span[1] - span[0] < unitLimit) return span;
    const target: [number, number] = [Math.max(span[0], sample.lines[0]), Math.min(span[1], sample.lines[1])];
    const inner = scopes
      .filter((s) => s.start >= first.start && s.end <= first.end)
      .filter((s) => lineAt(s.start) <= target[0] && lineAt(s.end) >= target[1])
      .sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    return inner ? within(inner) : span;
  };
  return within(program);
}

function withoutLines(text: string, [start, end]: readonly [number, number]) {
  const lines = text.split("\n");
  lines.splice(start - 1, end - start + 1);
  return lines.join("\n");
}

function prepare(sample: ReviewCase) {
  const fix = source("rev-parse", "--verify", `${sample.fix}^{commit}`);
  const before = source("rev-parse", `${fix}^`);
  assert(source("show", "-s", "--format=%s", fix).includes(`(#${sample.pr})`));
  assert(describesBug(sample, sample.issue), `Missing match for the known bug in #${sample.pr}.`);
  assert(!describesBug(sample, sample.title), `The title alone matches the bug in #${sample.pr}.`);
  if (sample.otherIssue) assert(!describesBug(sample, sample.otherIssue), `Wrong defect matched in #${sample.pr}.`);
  const diff = source(
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "-U0",
    "--inter-hunk-context=0",
    before,
    fix,
    "--",
    sample.file,
  );
  const anchor = (variant: Variant) => {
    for (const hunk of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
      const start = Number(variant === "before" ? hunk[1] : hunk[3]);
      const count = Number((variant === "before" ? hunk[2] : hunk[4]) ?? 1);
      const line = Math.max(start, sample.lines[0]);
      if (line < start + count && line <= sample.lines[1]) return line;
    }
    throw new Error(`#${sample.pr} has no changed target line in the ${variant} input.`);
  };
  const lines = { before: anchor("before"), after: anchor("after") };
  const added = addedUnit(sample, blob(before, sample.file).toString("utf8"));
  assert(added[0] <= lines.before && lines.before <= added[1], `#${sample.pr} target line is outside the added unit.`);
  return { sample, before, after: fix, lines, added };
}

function snapshot(dir: string, pair: ReturnType<typeof prepare>, variant: Variant, reviewer: ReviewerFiles) {
  const { sample, before, added } = pair;
  const repo = join(dir, "repo");
  mkdirSync(repo);
  git(repo, ["init", "--quiet", "-b", "main"]);
  git(repo, ["config", "core.autocrlf", "false"]);
  const write = (file: string, value: Buffer) => {
    const path = join(repo, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  };
  const commit = () => {
    git(repo, ["add", "--all", "--force", "."]);
    git(repo, ["commit", "--quiet", "--no-verify", "-m", "Update source"]);
    return git(repo, ["rev-parse", "HEAD"]);
  };
  const files =
    variant === "after"
      ? source("diff", "--no-renames", "--name-only", before, pair.after)
          .split("\n")
          .filter((path) => !reviewer.has(path))
      : [sample.file];
  execFileSync("sh", ["-c", 'git -C "$1" archive "$2" | tar -x -C "$3"', "sh", root, before, repo]);
  for (const [file, contents] of reviewer) write(file, contents);
  if (variant === "before")
    write(sample.file, Buffer.from(withoutLines(blob(before, sample.file).toString("utf8"), added)));
  const baseSha = commit();
  const entries = (cwd: string, ref: string) =>
    execFileSync("git", ["ls-tree", "-r", "-z", ref], { cwd, encoding: "utf8", maxBuffer: 1 << 26 })
      .split("\0")
      .filter((entry) => {
        const path = entry.slice(entry.indexOf("\t") + 1);
        return entry && !reviewer.has(path) && path !== sample.file;
      });
  assert.deepEqual(entries(repo, baseSha), entries(root, before));
  if (variant === "after") {
    assert.equal(
      git(repo, ["ls-tree", "--object-only", baseSha, "--", sample.file]),
      source("rev-parse", `${before}:${sample.file}`),
    );
  }
  for (const path of files) write(path, blob(pair[variant], path));
  const headSha = commit();
  if (variant === "before") {
    assert.equal(git(repo, ["diff", "--numstat", baseSha, headSha]), `${added[1] - added[0] + 1}\t0\t${sample.file}`);
  }
  for (const path of files) {
    assert.equal(git(repo, ["rev-parse", `HEAD:${path}`]), source("rev-parse", `${pair[variant]}:${path}`));
  }
  return { repo, baseSha, headSha, baseTree: git(repo, ["rev-parse", `${baseSha}^{tree}`]) };
}

function control(dir: string, sample: ReviewCase, line: number, variant: Variant, index: number) {
  const hit = {
    id: "case-finding",
    severity: "blocker",
    category: "bug",
    file: sample.file,
    line,
    issue: sample.issue,
    fix: "Correct the reported defect.",
  };
  const alternatives = [
    { name: "target", findings: [hit] },
    { name: "advisory", findings: [{ ...hit, severity: "advisory" }] },
    { name: "title-only", findings: [{ ...hit, issue: sample.title }] },
    { name: "other-line", findings: [{ ...hit, line: 1 }] },
    { name: "other-file", findings: [{ ...hit, file: "unrelated.ts" }] },
    { name: "clear", findings: [] },
  ];
  const control = alternatives[variant === "before" ? index % alternatives.length : (index + 5) % alternatives.length];
  assert(control);
  const { findings } = control;
  const response = makeClaudeStream({ findings, withdrawn: [] }, 0);
  writeFileSync(
    join(dir, "bin", "claude"),
    `#!/usr/bin/env bun
import { readFileSync, writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(join(dir, "input"))},readFileSync(0,"utf8"));
process.stdout.write(${JSON.stringify(response)});
`,
    { mode: 0o755 },
  );
  return control.name;
}

function review(pair: ReturnType<typeof prepare>, variant: Variant, index: number, reviewer: ReviewerFiles) {
  const dir = mkdtempSync(join(tmpdir(), "norbiai-case-"));
  const { sample } = pair;
  try {
    const { repo, baseSha, headSha, baseTree } = snapshot(dir, pair, variant, reviewer);
    const run = reviewFixture(dir, repo, baseSha);
    const line = pair.lines[variant];
    const expected = live ? null : control(dir, sample, line, variant, index);
    const pullRequest = variant === "after" ? fixPullRequest(sample) : { title: sample.title, body: "" };
    const result = run(headSha, {
      ...pullRequest,
      exitCode: null,
      env: { FULL_REVIEW: "true", GITHUB_REPOSITORY: "offline/review", REVIEW_TIMEOUT_MS: "900000" },
    });
    const { data, meta } = result.posted();
    const { tokens, seconds, toolCalls } = meta;
    if (data.status === "error") {
      assert(live, `#${sample.pr} review did not complete. ${data.error}`);
      return {
        baseTree,
        line,
        passed: false,
        matched: false,
        findings: [],
        error: String(data.error),
        tokens,
        seconds,
        toolCalls,
      };
    }
    assert(data.status === "pass" || data.status === "fail");
    assert.equal(meta.effort, "high");
    assert.equal(meta.model, "claude-opus-5-6");
    assert.equal(data.scope, "full");
    const findings = readObjectArray(data.findings);
    const blockers = findings.filter((item) => item.severity === "blocker");
    const matched = blockers.some(
      (item) =>
        item.file === sample.file &&
        typeof item.line === "number" &&
        sample.lines[0] <= item.line &&
        item.line <= sample.lines[1] &&
        describesBug(sample, `${item.issue} ${item.fix}`),
    );
    const passed = variant === "before" ? matched : blockers.length === 0;
    if (expected) {
      const prompt = readFileSync(join(dir, "input"), "utf8");
      const code = readFileSync(join(repo, sample.file), "utf8").split("\n")[line - 1];
      assert(code?.trim() && prompt.includes(`+${code}\n`), `Missing target line in #${sample.pr} ${variant}`);
      assert(prompt.includes(pullRequest.title), `Missing title in #${sample.pr} ${variant}`);
      assert.equal(prompt.includes("## What changed"), variant === "after", `Wrong body in #${sample.pr} ${variant}`);
      for (const answer of [sample.issue, sample.fix, pair.before.slice(0, 12), `#${sample.pr}`, "case-finding"])
        assert(!prompt.includes(answer));
      assert.equal(matched, expected === "target");
      assert.equal(passed, variant === "before" ? expected === "target" : ["clear", "advisory"].includes(expected));
      return { baseTree, line, inputBytes: Buffer.byteLength(prompt), control: expected };
    }
    return { baseTree, line, passed, matched, findings, error: undefined, tokens, seconds, toolCalls };
  } finally {
    execFileSync("rm", ["-rf", dir]);
  }
}

function main() {
  assert(
    options.every((arg) => /^(--live|--case=\d+|--reviewer=[0-9a-f]{7,40})$/.test(arg)),
    "Use --case=<PR number>, --reviewer=<commit> or --live.",
  );
  assert.equal(reviewCases.length, 20);
  assert.equal(new Set(reviewCases.map((c) => c.pr)).size, reviewCases.length);
  assert.deepEqual([...fixPullRequests.keys()].sort(), reviewCases.map((c) => String(c.pr)).sort());
  assert(samples.length, "No matching benchmark case.");
  if (revision) source("merge-base", "--is-ancestor", revision, "HEAD");
  const rules = source("ls-tree", "-r", "--name-only", revision ?? "HEAD")
    .split("\n")
    .filter((path) => path.endsWith("/AGENTS.md"));
  const files = new Map<string, Buffer>();
  for (const file of [runner, profile, ...rules]) {
    files.set(file, revision ? blob(revision, file) : readFileSync(join(root, file)));
  }
  const pairs = samples.map(prepare);
  const mode = live ? "live" : "verify";
  const results: {
    pr: number;
    before: string;
    after: string;
    file: string;
    added: readonly [number, number];
    issue: string;
    broken: ReturnType<typeof review>;
    fixed: ReturnType<typeof review>;
  }[] = [];
  const path = join(out, `norbiai-review-bench-${mode}-${revision ?? "local"}${selection ? `-${selection}` : ""}.json`);
  mkdirSync(out, { recursive: true });
  const version = (file: string) =>
    execFileSync("git", ["hash-object", "--stdin"], { input: files.get(file), encoding: "utf8" }).trim();
  const cases = source("hash-object", "scripts/norbiai-review-case-prs.json").trim();
  const reviewer = {
    runner: version(runner),
    profile: version(profile),
    cases,
    model: "claude-opus-5-6",
    effort: "high",
  };
  const started = new Date().toISOString();
  const save = () => {
    const complete = results.length === pairs.length;
    const score =
      live && complete
        ? {
            failedReviews: results.flatMap((r) =>
              (["broken", "fixed"] as const).filter((side) => r[side].error).map((side) => `${r.pr} ${side}`),
            ),
            missed: results.filter((r) => !r.broken.passed).map((r) => r.pr),
            blockedAfterFix: results.filter((r) => !r.fixed.passed).map((r) => r.pr),
            repeatedAfterFix: results.filter((r) => r.fixed.matched).map((r) => r.pr),
            passedPairs: results.filter((r) => r.broken.passed && r.fixed.passed).length,
          }
        : undefined;
    writeFileSync(
      path,
      `${JSON.stringify({ mode, reviewer, started, complete, planned: pairs.length, score, results }, null, 2)}\n`,
    );
    if (score) {
      process.stdout.write(`${JSON.stringify(score)}\n`);
      if (score.passedPairs !== pairs.length) process.exitCode = 1;
    }
  };
  save();
  for (const [index, pair] of pairs.entries()) {
    const { sample, before, after, added } = pair;
    const broken = review(pair, "before", index, files);
    const fixed = review(pair, "after", index, files);
    results.push({ pr: sample.pr, before, after, file: sample.file, added, issue: sample.issue, broken, fixed });
    save();
    process.stdout.write(`[${index + 1}/${pairs.length}] #${sample.pr} ${live ? "reviewed" : "verified"}\n`);
  }
  process.stdout.write(`${live ? "Live results" : "Scripted checks only. No model score."} ${path}\n`);
}
main();
