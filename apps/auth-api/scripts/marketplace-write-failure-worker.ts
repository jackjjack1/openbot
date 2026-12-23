import { Effect, Result } from "effect";
import { zipSync } from "fflate";
import { AgentMarketplace } from "../src/server/agent-marketplace";
import { AgentTemplates } from "../src/server/agent-templates";
import { SkillMarketplace } from "../src/server/skill-marketplace";

interface ProbeBindings {
  DB: D1Database;
  APPS_DB: D1Database;
  SKILLS: R2Bucket;
}

export interface MarketplaceWriteFailureCheck {
  name: string;
  passed: boolean;
  detail?: unknown;
}

type Catalog = "skill" | "agent";

interface VersionRow {
  id: string;
  owner_id: string;
  status: string;
  file_key: string | null;
}

interface ListingRow {
  id: string;
  approved_version_id: string | null;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const TABLES = {
  skill: {
    listings: "marketplace_skills",
    versions: "marketplace_skill_versions",
    owner: "skill_id",
    file: "bundle_key",
  },
  agent: {
    listings: "marketplace_agents",
    versions: "marketplace_agent_versions",
    owner: "agent_id",
    file: "avatar_key",
  },
} as const;

function account(id: string) {
  return {
    id,
    email: `${id}@example.test`,
    name: "Writer",
    avatarUrl: null,
    analyticsEnabled: null,
    chatColor: null,
  };
}

function skillArchive(name: string): Uint8Array {
  return zipSync({
    "SKILL.md": new TextEncoder().encode(`---\nname: ${name}\ndescription: Checks failed writes.\n---\nUse it.\n`),
  });
}

function countReads(database: D1Database, table: string) {
  const counter = { reads: 0, query: "" };
  const counted: D1Database = {
    prepare: (query) => {
      if (query.includes(table)) {
        counter.reads += 1;
        counter.query = query;
      }
      return database.prepare(query);
    },
    batch: (statements) => database.batch(statements),
    exec: (query) => database.exec(query),
    withSession: (constraint) => database.withSession(constraint),
    dump: () => database.dump(),
  };
  return { counter, counted };
}

async function outcome<A, E>(effect: Effect.Effect<A, E>): Promise<string> {
  const result = await Effect.runPromise(Effect.result(effect));
  return Result.isFailure(result) ? JSON.stringify(result.failure) : "ok";
}

async function probe(label: string, database: D1Database, files: R2Bucket): Promise<MarketplaceWriteFailureCheck[]> {
  const checks: MarketplaceWriteFailureCheck[] = [];
  const check = (name: string, passed: boolean, detail?: unknown) =>
    checks.push({ name: `${label}: ${name}`, passed, detail });
  const skills = new SkillMarketplace({ DB: database, SKILLS: files });
  const agents = new AgentMarketplace({ DB: database, SKILLS: files });

  const writer = async (id: string) => {
    if (label === "apps schema")
      await database.prepare("INSERT INTO apps_user_profiles(user_id, name) VALUES (?, ?)").bind(id, "Writer").run();
    else
      await database
        .prepare("INSERT INTO users(id, identity_key, email, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, `e2e:${id}`, `${id}@example.test`, "Writer", Date.now(), Date.now())
        .run();
    return account(id);
  };
  const versions = async (catalog: Catalog, ownerId: string) => {
    const table = TABLES[catalog];
    const result = await database
      .prepare(
        `SELECT v.id, v.${table.owner} AS owner_id, v.status, v.${table.file} AS file_key FROM ${table.versions} v
          WHERE v.${table.owner} = ? ORDER BY v.version`,
      )
      .bind(ownerId)
      .all<VersionRow>();
    return result.results;
  };
  const listings = async (catalog: Catalog, userId: string) => {
    const result = await database
      .prepare(`SELECT id, approved_version_id FROM ${TABLES[catalog].listings} WHERE owner_user_id = ?`)
      .bind(userId)
      .all<ListingRow>();
    return result.results;
  };
  const rowsWithoutFile = async (catalog: Catalog) => {
    const table = TABLES[catalog];
    const result = await database
      .prepare(`SELECT id, ${table.owner} AS owner_id, status, ${table.file} AS file_key FROM ${table.versions}`)
      .all<VersionRow>();
    const missing: string[] = [];
    for (const row of result.results)
      if (row.file_key !== null && !(await files.head(row.file_key))) missing.push(`${row.status} ${row.id}`);
    return missing;
  };
  const storedFiles = async (catalog: Catalog) =>
    (await files.list({ prefix: `${catalog}s/` })).objects.map((object) => object.key);
  const rowsWithoutListing = async (catalog: Catalog) => {
    const table = TABLES[catalog];
    const result = await database
      .prepare(
        `SELECT id FROM ${table.versions} WHERE NOT EXISTS
          (SELECT 1 FROM ${table.listings} l WHERE l.id = ${table.versions}.${table.owner})`,
      )
      .all<{ id: string }>();
    return result.results.map((row) => row.id);
  };
  const whileFailing = async <A>(events: readonly string[], action: () => Promise<A>): Promise<A> => {
    for (const [index, event] of events.entries())
      await database
        .prepare(`CREATE TRIGGER e2e_failure_${index} BEFORE ${event} BEGIN SELECT RAISE(ABORT, 'e2e_failure'); END`)
        .run();
    try {
      return await action();
    } finally {
      for (const index of events.keys()) await database.prepare(`DROP TRIGGER e2e_failure_${index}`).run();
    }
  };
  const submit = (catalog: Catalog, user: ReturnType<typeof account>, name: string, listingId?: string) =>
    catalog === "skill"
      ? outcome(
          skills.submit({
            user,
            archive: skillArchive(name),
            category: "productivity",
            icon: { bytes: PNG, mimeType: "image/png" },
            ...(listingId ? { skillId: listingId } : {}),
          }),
        )
      : outcome(
          agents.submit({
            user,
            snapshot: agentSnapshot(name, []),
            avatar: { bytes: PNG, mimeType: "image/png" },
            ...(listingId ? { agentId: listingId } : {}),
          }),
        );
  const review = (catalog: Catalog, versionId: string, approve: boolean) =>
    catalog === "skill"
      ? outcome(skills.review(versionId, approve ? "approve" : "reject", approve ? undefined : "No."))
      : outcome(agents.review(versionId, approve ? "approved" : "rejected", approve ? null : "No."));

  for (const catalog of ["skill", "agent"] as const) {
    const table = TABLES[catalog];
    const user = await writer(`${catalog}-writer`);
    const lastSubmitWrite = `UPDATE OF updated_at ON ${table.listings}`;
    const versionInsert = `INSERT ON ${table.versions}`;
    const goLive = `UPDATE OF approved_version_id ON ${table.listings}`;

    const failedNew = await whileFailing([lastSubmitWrite], () => submit(catalog, user, `Failed ${catalog}`));
    check(`${catalog}: a failed first submission tells the user`, failedNew !== "ok", failedNew);
    const listingsAfterFailure = await listings(catalog, user.id);
    check(`${catalog}: a failed first submission leaves no listing`, listingsAfterFailure.length === 0);
    const orphans = await rowsWithoutListing(catalog);
    check(`${catalog}: a failed first submission leaves no version without a listing`, orphans.length === 0, orphans);
    const leftFiles = await storedFiles(catalog);
    check(`${catalog}: a failed first submission leaves no file`, leftFiles.length === 0, leftFiles);

    const refusedNew = await whileFailing([versionInsert], () => submit(catalog, user, `Failed ${catalog}`));
    const filesAfterRefusal = await storedFiles(catalog);
    check(
      `${catalog}: a first submission whose version is not stored leaves no listing and no file`,
      refusedNew !== "ok" && (await listings(catalog, user.id)).length === 0 && filesAfterRefusal.length === 0,
      { refusedNew, filesAfterRefusal },
    );

    const first = await submit(catalog, user, `Live ${catalog}`);
    const listing = (await listings(catalog, user.id))[0];
    const firstVersion = listing ? (await versions(catalog, listing.id))[0] : undefined;
    check(`${catalog}: a submission works`, first === "ok" && firstVersion?.status === "pending", first);
    if (!listing || !firstVersion) continue;

    const failedReview = await whileFailing([goLive], () => review(catalog, firstVersion.id, true));
    const afterFailedReview = (await versions(catalog, listing.id))[0]?.status;
    check(
      `${catalog}: an approval that fails stays pending`,
      failedReview !== "ok" && afterFailedReview === "pending",
      { failedReview, status: afterFailedReview },
    );
    const retriedReview = await review(catalog, firstVersion.id, true);
    const live = (await listings(catalog, user.id))[0]?.approved_version_id;
    check(`${catalog}: a second try of the approval makes the version live`, live === firstVersion.id, {
      retriedReview,
      live,
    });
    const repeated = await review(catalog, firstVersion.id, true);
    check(`${catalog}: a repeated approval is refused`, repeated.includes("already_reviewed"), repeated);

    const filesBeforeUpdate = await storedFiles(catalog);
    const refusedUpdate = await whileFailing([versionInsert], () =>
      submit(catalog, user, `Live ${catalog}`, listing.id),
    );
    const filesAfterUpdate = await storedFiles(catalog);
    check(
      `${catalog}: an update whose version is not stored leaves only the files of the live version`,
      refusedUpdate !== "ok" && filesAfterUpdate.join() === filesBeforeUpdate.join(),
      { refusedUpdate, filesBeforeUpdate, filesAfterUpdate },
    );

    const failedUpdate = await whileFailing([lastSubmitWrite], () =>
      submit(catalog, user, `Live ${catalog}`, listing.id),
    );
    const missing = await rowsWithoutFile(catalog);
    check(
      `${catalog}: a failed update leaves no version without its file`,
      failedUpdate !== "ok" && missing.length === 0,
      { failedUpdate, missing },
    );
    const afterUpdate = await versions(catalog, listing.id);
    const kept = afterUpdate.find((row) => row.id === firstVersion.id);
    check(
      `${catalog}: a failed update keeps the live version and its file`,
      kept?.status === "approved" && kept.file_key !== null && (await files.head(kept.file_key)) !== null,
    );

    const failedCleanup = await whileFailing([lastSubmitWrite, `DELETE ON ${table.versions}`], () =>
      submit(catalog, user, `Live ${catalog}`, listing.id),
    );
    const missingAfterCleanup = await rowsWithoutFile(catalog);
    const stayed = (await versions(catalog, listing.id)).at(-1);
    check(
      `${catalog}: when the cleanup also fails, the version that stays keeps its file`,
      stayed?.status === "pending" && failedCleanup !== "ok" && missingAfterCleanup.length === 0,
      { failedCleanup, missingAfterCleanup },
    );

    const next = await submit(catalog, user, `Live ${catalog}`, listing.id);
    const nextVersion = (await versions(catalog, listing.id)).at(-1);
    const rejected = nextVersion ? await review(catalog, nextVersion.id, false) : "no version";
    const afterReject = (await versions(catalog, listing.id)).at(-1)?.status;
    const liveAfterReject = (await listings(catalog, user.id))[0]?.approved_version_id;
    check(
      `${catalog}: a rejection does not change the live version`,
      next === "ok" && rejected === "ok" && afterReject === "rejected" && liveAfterReject === live,
      { next, rejected, afterReject },
    );
  }

  const skillWriter = await writer("agent-skill-writer");
  const agentWriter = await writer("agent-with-skills-writer");
  const approved: { skillId: string; versionId: string; slug: string; name: string; version: number }[] = [];
  for (const name of ["Alpha tool", "Beta tool", "Gamma tool"]) {
    await submit("skill", skillWriter, name);
    const row = await database
      .prepare(
        `SELECT v.id, v.skill_id, v.version, v.name, s.slug FROM marketplace_skill_versions v
          JOIN marketplace_skills s ON s.id = v.skill_id WHERE v.name = ?`,
      )
      .bind(name)
      .first<{ id: string; skill_id: string; version: number; name: string; slug: string }>();
    if (!row) continue;
    if (name !== "Gamma tool") await review("skill", row.id, true);
    approved.push({
      skillId: row.skill_id,
      versionId: row.id,
      slug: row.slug,
      name: row.name,
      version: row.version,
    });
  }
  const [alpha, beta, pending] = approved;
  if (!alpha || !beta || !pending) {
    check("the skills for the agent checks exist", false, approved);
    return checks;
  }
  const { counter, counted } = countReads(database, "marketplace_skill_versions");
  const countedAgents = new AgentMarketplace({ DB: counted, SKILLS: files });
  const countedTemplates = new AgentTemplates({ DB: counted, SKILLS: files });
  const cases = [
    { name: "no skills", skills: [], agent: "ok", template: "ok", reads: 0 },
    { name: "approved skills", skills: [alpha, beta, alpha], agent: "ok", template: "ok", reads: 1 },
    { name: "a pending skill", skills: [alpha, pending], agent: "Gamma tool", template: "Gamma tool", reads: 1 },
    {
      name: "another skill ID",
      skills: [{ ...alpha, skillId: beta.skillId }],
      agent: "Alpha tool",
      template: "Alpha tool",
      reads: 1,
    },
    {
      name: "two wrong skills",
      skills: [
        { ...beta, version: 9 },
        { ...alpha, slug: "x" },
      ],
      agent: "Beta tool",
      template: "Beta tool",
      reads: 1,
    },
    { name: "a changed name", skills: [{ ...alpha, name: "Renamed" }], agent: "Renamed", template: "ok", reads: 1 },
    {
      name: "an unknown version",
      skills: [beta, { ...alpha, versionId: "missing" }],
      agent: "Alpha tool",
      template: "Alpha tool",
      reads: 1,
    },
  ];
  const matches = (result: string, expected: string) =>
    expected === "ok"
      ? result === "ok"
      : result.includes("invalid_skill") && result.includes(`The skill ${expected} is not an approved version.`);
  for (const entry of cases) {
    counter.reads = 0;
    const agent = await outcome(
      countedAgents.submit({ user: agentWriter, snapshot: agentSnapshot("Skilled", entry.skills), avatar: null }),
    );
    const agentReads = counter.reads;
    counter.reads = 0;
    const template = await outcome(
      countedTemplates.publish({
        user: agentWriter,
        sourceAgentId: "source-agent",
        snapshot: {
          ...agentSnapshot("Skilled", []),
          skills: [
            ...entry.skills.map((skill) => ({ kind: "marketplace", ...skill })),
            { kind: "embedded", slug: "local-tool", name: "Local tool", markdown: "# Local tool" },
          ],
        },
        avatar: null,
      }),
    );
    const templateReads = counter.reads;
    check(`agent with ${entry.name}: same answer`, matches(agent, entry.agent), agent);
    check(`template with ${entry.name}: same answer`, matches(template, entry.template), template);
    check(`${entry.name}: ${entry.reads} skill reads`, agentReads === entry.reads && templateReads === entry.reads, {
      agentReads,
      templateReads,
    });
  }
  const plan = await database
    .prepare(`EXPLAIN QUERY PLAN ${counter.query}`)
    .bind(...Array.from(counter.query.matchAll(/\?/g), () => "[]"))
    .all<{ detail: string }>();
  const steps = plan.results.map((row) => row.detail);
  check(
    "the skill read finds each version by its ID",
    steps.some((step) => step.startsWith("SEARCH versions") && step.includes("(id=?)")),
    steps,
  );
  return checks;
}

function agentSnapshot(name: string, skills: readonly unknown[]) {
  return {
    agentId: "source-agent",
    name,
    title: "Checks",
    description: "Checks failed writes.",
    avatarSeed: "e2e-seed",
    avatarHue: null,
    skills,
    routines: [],
  };
}

async function emptyBucket(bucket: R2Bucket): Promise<void> {
  const stored = await bucket.list();
  await Promise.all(stored.objects.map((object) => bucket.delete(object.key)));
}

export default {
  async fetch(request: Request, env: ProbeBindings): Promise<Response> {
    if (new URL(request.url).pathname !== "/__probe") return new Response("not found", { status: 404 });
    const main = await probe("main schema", env.DB, env.SKILLS);
    await emptyBucket(env.SKILLS);
    const apps = await probe("apps schema", env.APPS_DB, env.SKILLS);
    return Response.json([...main, ...apps]);
  },
};
