import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentSummary } from "@openbot/contracts/ipc";
import { agentSkillsQuery, chatSkillsQuery } from "../apps/mobile/src/features/agents/model/agent-skills-query";
import { mentionSkillsFrom, suggestMentionSkills } from "../apps/mobile/src/features/chat/model/mention-skills";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { CentralAuthManager } from "../src/main/central-auth-manager";
import { SkillMarketplaceService } from "../src/main/skill-marketplace-service";

const OUTPUT = join(resolve(import.meta.dirname, ".."), ".openbot-build", "mobile-skill-picker-e2e");
const ROOT_VARIABLE = "OPENBOT_SKILL_PICKER_E2E_ROOT";
const SERVER_ID = "server-1";
const AGENT_ID = "agent-1";
const GLOBAL_SKILLS = Array.from({ length: 12 }, (_, index) => `a-global-${String(index + 1).padStart(2, "0")}`);

function writeSkill(folder: string, name: string, text = `---\nname: ${name}\ndescription: Uses deploy.\n---\n`) {
  const directory = join(folder, ".agents", "skills", name);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "SKILL.md"), text);
}

async function checkPicker(root: string) {
  const home = join(root, "home");
  const workspacePath = join(root, "workspace");
  assert.equal(realpathSync(homedir()), realpathSync(home));
  for (const name of GLOBAL_SKILLS) writeSkill(home, name);
  writeSkill(home, "deploy");
  writeSkill(home, "résumé");
  writeSkill(workspacePath, "z-workspace");
  writeSkill(workspacePath, "broken", "# No frontmatter\n");

  const agent: AgentSummary = {
    id: AGENT_ID,
    name: "Skill agent",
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
    avatarSeed: AGENT_ID,
    avatarHue: null,
    avatarUrl: null,
  };
  const auth = new CentralAuthManager({
    apiUrl: "https://example.invalid",
    storagePath: join(root, "auth.json"),
    canPersist: () => false,
    encrypt: (value) => Buffer.from(value),
    decrypt: (value) => value.toString("utf8"),
  });
  const host = new SkillMarketplaceService(auth, () => [agent]);
  const loadAgentSkills = (agentId: string, _serverId: string, manage = false) =>
    runCauseEffect(manage ? host.listInstalled(agentId) : host.listInstalledForChatTags(agentId, { problems: true }));
  const scope = ["https://example.invalid", "owner", 1] as const;
  const settings = agentSkillsQuery(scope, SERVER_ID, AGENT_ID, true, loadAgentSkills);
  const chat = chatSkillsQuery(scope, SERVER_ID, AGENT_ID, loadAgentSkills);
  const settingsNames = ((await settings.queryFn()) ?? []).map((skill) => skill.name);
  const apps = [
    { id: "app-1", name: "Mail", enabled: true },
    { id: "app-2", name: "Off", enabled: false },
  ];
  const picker = mentionSkillsFrom((await chat.queryFn()) ?? [], apps);
  const names = (query: string) => suggestMentionSkills(picker, query).map((skill) => skill.name);

  assert.deepEqual(settingsNames, ["broken", "z-workspace"], "the Skills screen keeps the agent's own skills");
  assert.deepEqual(
    picker.map((skill) => skill.name),
    [...GLOBAL_SKILLS, "deploy", "résumé", "z-workspace", "Mail"],
    "the chat offers global and workspace skills, and no broken skill or disabled app",
  );
  const opened = names("");
  assert.deepEqual(
    opened,
    ["z-workspace", ...GLOBAL_SKILLS.slice(0, 7), "Mail"],
    "the agent's own skills come first and apps keep their rows",
  );
  const typed = names("deploy");
  assert.equal(typed[0], "deploy", "a name match comes before the description matches");
  assert.deepEqual(names("global-12"), ["a-global-12"], "a global skill past the first rows is found by name");
  assert.deepEqual(names("resume"), ["résumé"], "a search without accents finds the skill");
  assert.deepEqual(names("mail"), ["Mail"]);
  assert.deepEqual(names("nothing"), []);

  assert.notDeepEqual(chat.queryKey, settings.queryKey, "the two lists do not share a cache entry");

  mkdirSync(OUTPUT, { recursive: true });
  const report = join(OUTPUT, "report.json");
  const result = { settings: settingsNames, chat: picker.map((skill) => skill.name), opened, typed };
  writeFileSync(report, `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`Mobile skill picker checks passed. Report: ${report}\n`);
}

const childRoot = process.env[ROOT_VARIABLE];
if (childRoot) {
  await checkPicker(childRoot);
} else {
  const root = mkdtempSync(join(tmpdir(), "openbot-mobile-skill-picker-"));
  const home = join(root, "home");
  mkdirSync(home);
  try {
    const child = spawnSync(process.execPath, [import.meta.filename], {
      env: { ...process.env, HOME: home, USERPROFILE: home, [ROOT_VARIABLE]: root },
      stdio: "inherit",
      timeout: 60_000,
    });
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
