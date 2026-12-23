import type { McpInstallRefusal, McpInstallRequest } from "@openbot/contracts/mcp-install-links";
import type { AppTextKey } from "@openbot/i18n";
import { Button, Plug, RadioGroup, Text } from "@openbot/ui";
import { createSignal, For, Show } from "solid-js";
import { useText } from "../../text";
import { WizardDialog } from "../settings/IntegrationLayout";

export interface McpInstallLinkServer {
  id: string;
  name: string;
}

const REFUSAL_TEXT = {
  config: "mcp.installLink.refused.config",
  name: "mcp.installLink.refused.name",
  stdio: "mcp.installLink.refused.stdio",
  transport: "mcp.installLink.refused.transport",
  credentials: "mcp.installLink.refused.credentials",
  url: "mcp.installLink.refused.url",
} as const satisfies Record<McpInstallRefusal, AppTextKey>;

export function McpInstallLinkDialog(props: {
  request: McpInstallRequest;
  servers: readonly McpInstallLinkServer[];
  initialServerId?: string | undefined;
  onContinue: (serverId: string) => void;
  onClose: () => void;
}) {
  const { t } = useText();
  const ready = () => (props.request.status === "ready" ? props.request.server : null);
  const usable = () => ready() !== null && props.servers.length > 0;
  const [picked, setPicked] = createSignal<string | null>(null);
  const serverId = () => {
    const listed = (id: string | null | undefined) => props.servers.find((server) => server.id === id)?.id;
    return listed(picked()) ?? listed(props.initialServerId) ?? props.servers[0]?.id ?? "";
  };
  const title = () =>
    props.request.status === "refused" ? t("mcp.installLink.refusedTitle") : t("mcp.installLink.title");
  const description = () => {
    if (props.request.status === "refused") return t(REFUSAL_TEXT[props.request.reason]);
    return props.servers.length > 0 ? t("mcp.installLink.description") : t("mcp.installLink.noServer");
  };
  return (
    <WizardDialog
      open={true}
      closeLabel={t("common.close")}
      onClose={props.onClose}
      logo={<Plug />}
      link={usable() ? "connecting" : "broken"}
      title={title()}
      description={description()}
      onSubmit={() => {
        if (usable() && serverId()) props.onContinue(serverId());
      }}
      footer={
        <Show
          when={usable()}
          fallback={
            <Button type="button" variant="outline" onClick={props.onClose}>
              {t("common.done")}
            </Button>
          }
        >
          <Button type="button" variant="outline" onClick={props.onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={!serverId()}>
            {t("common.continue")}
          </Button>
        </Show>
      }
    >
      <Show when={ready()}>
        {(server) => (
          <div>
            <Text as="p" variant="body-sm">
              {server().name}
            </Text>
            <Text as="p" variant="caption" tone="muted">
              {server().url}
            </Text>
          </div>
        )}
      </Show>
      <Show when={usable() && (props.servers.length > 1 || props.servers[0]?.id !== props.initialServerId)}>
        <RadioGroup.Root
          class="settings-mobile-route-choice"
          aria-label={t("mcp.installLink.server")}
          value={serverId()}
          onChange={setPicked}
        >
          <For each={props.servers} keyed={(server) => server.id}>
            {(server) => (
              <RadioGroup.Item class="settings-mobile-route-option" value={server().id}>
                <RadioGroup.ItemInput />
                <RadioGroup.ItemControl class="settings-mobile-route-card">
                  <span class="settings-mobile-route-dot" aria-hidden="true" />
                  <span class="settings-mobile-route-text">
                    <RadioGroup.ItemLabel class="settings-mobile-route-name">{server().name}</RadioGroup.ItemLabel>
                  </span>
                </RadioGroup.ItemControl>
              </RadioGroup.Item>
            )}
          </For>
        </RadioGroup.Root>
      </Show>
    </WizardDialog>
  );
}
