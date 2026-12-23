import type { MarketplaceListingLink } from "@openbot/contracts/marketplace-links";
import type { McpInstallRequest } from "@openbot/contracts/mcp-install-links";
import { handler, type IpcGroupHandlers } from "./define-ipc-group";

interface MarketplaceLinkIpcDependencies {
  takePendingListing: () => MarketplaceListingLink | null;
  takePendingMcpInstall: () => McpInstallRequest | null;
}

export function marketplaceLinkIpcHandlers({
  takePendingListing,
  takePendingMcpInstall,
}: MarketplaceLinkIpcDependencies): Pick<IpcGroupHandlers, "marketplace"> {
  return {
    marketplace: {
      takePendingListing: handler(takePendingListing),
      takePendingMcpInstall: handler(takePendingMcpInstall),
    },
  };
}
