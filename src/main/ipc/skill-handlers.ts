import { Effect } from "effect";
import { runCauseEffect } from "../../backend/effect-boundary";
import { localSkillTools } from "../local-skill-tools";
import type { PluginCatalogService } from "../plugin-catalog-service";
import type { SkillMarketplaceService } from "../skill-marketplace-service";
import {
  parseInstallSkill,
  parseMarketplaceSkillQuery,
  parseSetEnabledSkill,
  parseUninstallSkill,
  requireSkillId,
} from "./app-inputs";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";
import { parseInstallLocalSkill, parseReadLocalSkill } from "./local-skill-inputs";
import { nullishPayload, stringPayload } from "./validation";

export interface SkillIpcDependencies {
  skills: SkillMarketplaceService;
  pluginCatalog: Pick<PluginCatalogService, "load">;
}

export function skillIpcHandlers({ skills, pluginCatalog }: SkillIpcDependencies): Pick<IpcGroupHandlers, "skills"> {
  return {
    skills: {
      localList: handler(async () => (await runCauseEffect(localSkillTools(skills).list())).skills),
      localGet: payloadHandler(parseReadLocalSkill, (input) => runCauseEffect(localSkillTools(skills).get(input))),
      localInstall: payloadHandler(parseInstallLocalSkill, (input) =>
        runCauseEffect(localSkillTools(skills).install(input)),
      ),
      list: payloadHandler(nullishPayload(parseMarketplaceSkillQuery), (query) => runCauseEffect(skills.list(query))),
      get: payloadHandler(requireSkillId, (skillId) => runCauseEffect(skills.get(skillId))),
      getBySlug: payloadHandler(stringPayload("slug"), (slug) => runCauseEffect(skills.getBySlug(slug))),
      pluginCatalog: handler(() => Effect.runPromise(pluginCatalog.load())),
      listInstalled: payloadHandler(stringPayload("agentId"), (agentId) =>
        runCauseEffect(skills.listInstalled(agentId)),
      ),
      install: payloadHandler(parseInstallSkill, (installation) => runCauseEffect(skills.install(installation))),
      uninstall: payloadHandler(parseUninstallSkill, (removal) => runCauseEffect(skills.uninstall(removal))),
      setEnabled: payloadHandler(parseSetEnabledSkill, (change) => runCauseEffect(skills.setEnabled(change))),
    },
  };
}
