import type { McpServerConfig } from "@openbot/contracts/ipc";
import type { ComposerApp } from "@openbot/ui/data";
import { connectorSummary } from "@openbot/ui/features/connectors/ConnectorDetailPanel";
import { CONNECTOR_LISTINGS } from "@openbot/ui/features/connectors/connector-catalog";
import { isConnectorId } from "@openbot/ui/features/connectors/connectors";
import type { MarketplaceSuggestionState } from "@openbot/ui/features/conversation/MarketplaceSuggestionCard";
import { isPluginAppConfig, type MarketplacePluginDetail } from "@openbot/ui/features/settings/marketplace-plugins";
import type { TextValue } from "@openbot/ui/text";
import type { ConnectorRegistry } from "../connectors/connector-registry";
import { localizedPlugin } from "../settings/marketplace-plugin-text";

type ConnectorEntry = ReturnType<ConnectorRegistry["get"]>;

export function pluginConnectState(
  plugin: MarketplacePluginDetail | undefined,
  mcpServers: readonly McpServerConfig[],
): MarketplaceSuggestionState {
  const apps = plugin?.apps ?? [];
  const held = apps.map((app) => mcpServers.some((config) => isPluginAppConfig(config, app)));
  if (held.length > 0 && held.every(Boolean)) return "connected";
  return held.some(Boolean) ? "attention" : "available";
}

export function connectorConnectState(entry: ConnectorEntry, t: TextValue["t"]): MarketplaceSuggestionState {
  if (entry.access === "loading") return "busy";
  if (entry.access !== "available") return "unavailable";
  if (entry.controller.busy()) return "busy";
  const { status } = connectorSummary(entry.controller.detail, t);
  if (status === "connected") return "connected";
  if (status === "connecting") return "busy";
  return status === "attention" ? "attention" : "available";
}

export function appsToConnect(input: {
  connectors: ConnectorRegistry | undefined;
  plugins: readonly MarketplacePluginDetail[];
  mcpServers: readonly McpServerConfig[];
  t: TextValue["t"];
}): ComposerApp[] {
  const { connectors, plugins, mcpServers, t } = input;
  if (connectors && !connectors.canManage()) return [];
  const connectorApps = (connectors?.entries() ?? []).flatMap((entry): ComposerApp[] => {
    if (connectorConnectState(entry, t) !== "available") return [];
    const listing = CONNECTOR_LISTINGS[entry.id];
    return [
      { id: entry.id, name: t(listing.title), description: t(listing.tagline), iconUrl: null, mark: listing.Mark },
    ];
  });
  const pluginApps = plugins.flatMap((plugin): ComposerApp[] => {
    if (isConnectorId(plugin.slug) || plugin.apps.length === 0) return [];
    if (pluginConnectState(plugin, mcpServers) !== "available") return [];
    const description = localizedPlugin(plugin, t).tagline;
    return [{ id: plugin.slug, name: plugin.name, description, iconUrl: plugin.iconUrl }];
  });
  return [...connectorApps, ...pluginApps];
}
