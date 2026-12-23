import type { ServerSummary } from "@openbot/contracts/ipc";
import type { McpInstallRequest, McpInstallServer } from "@openbot/contracts/mcp-install-links";
import { McpInstallLinkDialog } from "@openbot/ui/features/marketplace/McpInstallLinkDialog";
import { createMemo, onSettled, Show, untrack } from "solid-js";

export function McpInstallLinkPrompt(props: {
  request: McpInstallRequest;
  servers: readonly ServerSummary[];
  canAdd: (server: ServerSummary) => boolean;
  activeServerId: string | undefined;
  selectServer: (serverId: string) => Promise<boolean>;
  onOpen: (server: McpInstallServer) => void;
  onClose: () => void;
}) {
  const targets = createMemo(() =>
    props.servers.filter((server) => props.canAdd(server)).map((server) => ({ id: server.id, name: server.name })),
  );
  const direct = untrack(() => {
    const only = targets().length === 1 ? targets()[0] : undefined;
    return props.request.status === "ready" && only?.id === props.activeServerId ? props.request.server : null;
  });
  onSettled(() => {
    if (direct) props.onOpen(direct);
  });
  const open = async (serverId: string) => {
    if (props.request.status !== "ready") return;
    const server = props.request.server;
    if (serverId !== props.activeServerId && !(await props.selectServer(serverId))) return;
    props.onOpen(server);
  };
  return (
    <Show when={!direct}>
      <McpInstallLinkDialog
        request={props.request}
        servers={targets()}
        initialServerId={props.activeServerId}
        onContinue={(serverId) => void open(serverId)}
        onClose={props.onClose}
      />
    </Show>
  );
}
