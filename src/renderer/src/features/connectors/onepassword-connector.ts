import { DISCONNECTED_ONEPASSWORD_CONNECTOR, type OnePasswordConnectorStatus } from "@openbot/contracts/ipc";
import { classifyFailure } from "@openbot/telemetry";
import { currentText } from "@openbot/ui/text";
import { actionToast } from "../../action-toast";
import {
  type ConnectorAnalyticsAction,
  type ConnectorController,
  createConnectorActions,
  createConnectorStatus,
  NO_WATCH,
} from "./connector-controller";
import { type OnePasswordConnectorPort, onePasswordConnectorPort } from "./onepassword-connector-port";

export function createOnePasswordConnector(
  port: () => OnePasswordConnectorPort = onePasswordConnectorPort,
  hostName?: () => string | undefined,
): ConnectorController {
  const actions = createConnectorActions("connector.onePassword.actionFailed", "onepassword");
  const { status, read, statusError, show, reload } = createConnectorStatus(
    port,
    DISCONNECTED_ONEPASSWORD_CONNECTOR,
    actions.disposed,
  );

  const run = (action: () => Promise<OnePasswordConnectorStatus>, waits = true, track?: ConnectorAnalyticsAction) =>
    actions.run(action, { waits, done: show, ...(track ? { track } : {}) });

  const checkSetup = () => {
    void port()
      .checkSetup()
      .then((next) => {
        if (!actions.disposed()) show(next);
      })
      .catch(() => undefined);
  };

  const openApp = () => {
    void port()
      .openApp()
      .catch((error: unknown) => {
        if (actions.disposed()) return;
        const { t, errorMessage } = currentText();
        actionToast.error(errorMessage(error, t("connector.onePassword.openAppFailed")), {
          report: { operation: "other", source: "action", cause_code: classifyFailure(error) },
        });
      });
  };

  return {
    id: "onepassword",
    ready: read,
    available: () => true,
    busy: actions.busy,
    reload,
    watch: NO_WATCH,
    detail: {
      id: "onepassword",
      props: {
        get status() {
          return status();
        },
        get busy() {
          return actions.busy();
        },
        get hostName() {
          return hostName?.();
        },
        get statusError() {
          return statusError();
        },
        onRetry: reload,
        onWatchSetup: () => {
          checkSetup();
          window.addEventListener("focus", checkSetup);
          return () => window.removeEventListener("focus", checkSetup);
        },
        onCheckSetup: checkSetup,
        onInstallCli: () => run(() => port().installCli()),
        onOpenApp: openApp,
        onConnect: (accountId) => run(() => port().connect({ accountId }), true, "connect_started"),
        onConnectWithToken: (token) => run(() => port().connectWithToken(token), true, "connected"),
        onCancel: () => run(() => port().cancel(), false),
        onDisconnect: () => run(() => port().disconnect(), true, "disconnected"),
      },
    },
  };
}
