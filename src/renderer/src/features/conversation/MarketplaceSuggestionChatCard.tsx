import type { McpServerConfig } from "@openbot/contracts/ipc";
import type { AgentMessage } from "@openbot/ui/data";
import { CONNECTOR_LISTINGS } from "@openbot/ui/features/connectors/connector-catalog";
import { isConnectorId } from "@openbot/ui/features/connectors/connectors";
import {
  MarketplaceSuggestionCard,
  type MarketplaceSuggestionState,
} from "@openbot/ui/features/conversation/MarketplaceSuggestionCard";
import { useText } from "@openbot/ui/text";
import { createEffect, createMemo } from "solid-js";
import type { ConnectorRegistry } from "../connectors/connector-registry";
import { marketplacePlugins } from "../settings/marketplace-plugin-source";
import { localizedPlugin } from "../settings/marketplace-plugin-text";
import { useConversationViewScope } from "./conversation-scope";
import { connectorConnectState, pluginConnectState } from "./marketplace-app-state";
import { dismissMarketplaceSuggestion, marketplaceSuggestionDismissed } from "./marketplace-suggestion-dismissals";

export interface MarketplaceSuggestionChatCardProps {
  messageId: string;
  appId: string;
  connectors?: ConnectorRegistry | undefined;
  mcpServers?: readonly McpServerConfig[] | undefined;
  onOpenMarketplaceApp?: ((request: { appId: string; connect: boolean }) => void) | undefined;
}

export function marketplaceSuggestionKnown(appId: string): boolean {
  return isConnectorId(appId) || marketplacePlugins().some((plugin) => plugin.slug === appId);
}

export function MarketplaceSuggestionChatCard(props: MarketplaceSuggestionChatCardProps) {
  const { t } = useText();
  const plugin = createMemo(() => marketplacePlugins().find((candidate) => candidate.slug === props.appId));
  const connector = () => {
    const id = props.appId;
    return isConnectorId(id) ? (props.connectors?.get(id) ?? { id, access: "hidden" as const }) : undefined;
  };
  const watched = createMemo(() => {
    const entry = connector();
    return entry?.id === "whatsapp" && "controller" in entry ? entry.controller : null;
  });
  createEffect(watched, (controller) => controller?.watch());
  const listing = () => {
    const entry = connector();
    return entry ? CONNECTOR_LISTINGS[entry.id] : undefined;
  };
  const description = () => {
    const known = listing();
    if (known) return t(known.tagline);
    const found = plugin();
    return found ? localizedPlugin(found, t).tagline : "";
  };
  const state = (): MarketplaceSuggestionState => {
    const entry = connector();
    return entry ? connectorConnectState(entry, t) : pluginConnectState(plugin(), props.mcpServers ?? []);
  };
  const name = () => {
    const known = listing();
    return known ? t(known.title) : (plugin()?.name ?? props.appId);
  };
  const open = (connect: boolean) => props.onOpenMarketplaceApp?.({ appId: props.appId, connect });
  const unavailableText = () => {
    if (connector()?.access === "local-only") return t("chat.suggestion.localOnly", { name: name() });
    if (props.connectors && !props.connectors.canManage()) return t("chat.suggestion.notAllowed", { name: name() });
    return t("chat.suggestion.unavailable", { name: name() });
  };
  return (
    <MarketplaceSuggestionCard
      kind="app"
      name={name()}
      description={description()}
      iconUrl={plugin()?.iconUrl ?? null}
      mark={listing()?.Mark()}
      state={state()}
      unavailableText={unavailableText()}
      dismissed={marketplaceSuggestionDismissed(props.messageId)}
      onConnect={props.onOpenMarketplaceApp ? () => open(true) : undefined}
      onOpenDetails={props.onOpenMarketplaceApp && state() !== "unavailable" ? () => open(false) : undefined}
      onDismiss={() => dismissMarketplaceSuggestion(props.messageId, true)}
      onRestore={() => dismissMarketplaceSuggestion(props.messageId, false)}
    />
  );
}

export function useThreadMarketplaceSuggestionCard() {
  const { props, mcpServers } = useConversationViewScope();
  return (message: AgentMessage) => {
    const marker = message.actionMarker;
    if (marker?.kind !== "marketplace-suggestion" || !marketplaceSuggestionKnown(marker.appId)) return undefined;
    return (
      <MarketplaceSuggestionChatCard
        messageId={message.id}
        appId={marker.appId}
        connectors={props.connectors}
        mcpServers={mcpServers()}
        onOpenMarketplaceApp={props.onOpenMarketplaceApp}
      />
    );
  };
}
