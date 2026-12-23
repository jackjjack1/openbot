import { runCauseEffect } from "../../backend/effect-boundary";
import type { AgentMarketplaceService } from "../agent-marketplace-service";
import { parseInstallMarketplaceAgent, parseMarketplaceAgentQuery } from "./app-inputs";
import { type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";
import { nullishPayload, stringPayload } from "./validation";

export interface MarketplaceAgentIpcDependencies {
  marketplaceAgents: AgentMarketplaceService;
}

export function marketplaceAgentIpcHandlers({
  marketplaceAgents,
}: MarketplaceAgentIpcDependencies): Pick<IpcGroupHandlers, "marketplaceAgents"> {
  return {
    marketplaceAgents: {
      list: payloadHandler(nullishPayload(parseMarketplaceAgentQuery), (query) =>
        runCauseEffect(marketplaceAgents.list(query)),
      ),
      get: payloadHandler(stringPayload("agentId"), (agentId) => runCauseEffect(marketplaceAgents.get(agentId))),
      getListing: payloadHandler(stringPayload("agentId"), (agentId) =>
        runCauseEffect(marketplaceAgents.getListing(agentId)),
      ),
      install: payloadHandler(parseInstallMarketplaceAgent, (installation) =>
        runCauseEffect(marketplaceAgents.install(installation)),
      ),
    },
  };
}
