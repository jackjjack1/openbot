import { type BitwardenConnectorStatus, DISCONNECTED_BITWARDEN_CONNECTOR } from "@openbot/contracts/ipc";
import { type BitwardenConnectorPort, bitwardenConnectorPort } from "./bitwarden-connector-port";
import {
  type ConnectorAnalyticsAction,
  type ConnectorController,
  createConnectorActions,
  createConnectorStatus,
  NO_WATCH,
} from "./connector-controller";

export function createBitwardenConnector(
  port: () => BitwardenConnectorPort = bitwardenConnectorPort,
  hostName?: () => string | undefined,
): ConnectorController {
  const actions = createConnectorActions("connector.bitwarden.actionFailed", "bitwarden");
  const { status, read, statusError, show, reload } = createConnectorStatus(
    port,
    DISCONNECTED_BITWARDEN_CONNECTOR,
    actions.disposed,
  );

  const run = (action: () => Promise<BitwardenConnectorStatus>, track: ConnectorAnalyticsAction) =>
    actions.run(action, { done: show, track });

  return {
    id: "bitwarden",
    ready: read,
    available: () => true,
    busy: actions.busy,
    reload,
    watch: NO_WATCH,
    detail: {
      id: "bitwarden",
      props: {
        get status() {
          return status();
        },
        get busy() {
          return actions.busy();
        },
        get statusError() {
          return statusError();
        },
        get hostName() {
          return hostName?.();
        },
        onRetry: reload,
        onConnect: (key) => run(() => port().connect(key), "connected"),
        onConnectHost: (input) => run(() => port().connectHost(input), "connected"),
        onDisconnect: () => run(() => port().disconnect(), "disconnected"),
      },
    },
  };
}
