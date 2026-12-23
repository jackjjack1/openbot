import { loopbackCallback, type McpServerConfig, relayCallbackQuery } from "@openbot/contracts/ipc";
import {
  MOBILE_MCP_SIGN_IN_RETURN,
  mcpSignInReturnClient,
  mcpSignInReturnQuery,
} from "@openbot/contracts/mcp-sign-in-return";
import { sourceText as hostText, matchingSourceKeys } from "@openbot/i18n/source";
import { openAuthSessionAsync } from "expo-web-browser";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Linking } from "react-native";
import {
  type LoopbackSignInReturn,
  listenForLoopbackReturn,
  stopLoopbackReturn,
} from "@/features/servers/model/loopback-sign-in-return";
import {
  awaitMcpSignInReturn,
  deliverMcpSignInReturn,
  forgetMcpSignInReturn,
  rememberMcpSignInReturn,
} from "@/features/servers/model/mcp-sign-in-returns";
import { relayPage } from "@/features/servers/model/provider-admin";
import { useRelayStatusRetry } from "@/features/servers/model/use-relay-status-retry";
import { useMobileWorkspaceActions } from "@/features/workspace/context/mobile-workspace-context";
import { useText } from "@/shared/lib/text";
import { useAppForeground } from "@/shared/lib/use-app-foreground";

const RELAY_POLL_MS = 1_000;

export const RELAY_PASTE_PLACEHOLDER = "http://localhost/callback?code=…";

export type McpSignInRelayState =
  | { phase: "idle" }
  | { phase: "waiting"; flowId: string }
  | {
      phase: "signIn";
      flowId: string;
      url: string;
      state: string | null;
      paste: boolean;
      returnsToApp: boolean;
      openedInApp: boolean;
    };

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, RELAY_POLL_MS));

function returnsToApp(pageUrl: string): boolean {
  try {
    return mcpSignInReturnClient(new URL(pageUrl).searchParams.get("redirect_uri")) === "app";
  } catch {
    return false;
  }
}

function loopbackReturn(pageUrl: string): LoopbackSignInReturn | null {
  const callback = loopbackCallback(pageUrl);
  return callback?.state ? { port: callback.port, path: callback.path, state: callback.state } : null;
}

function stopLoopback(loopback: RefObject<LoopbackSignInReturn | null>): void {
  if (!loopback.current) return;
  loopback.current = null;
  stopLoopbackReturn();
}

export class McpSignInResultError extends Error {
  constructor(
    message: string,
    readonly sourceKey: string | undefined,
  ) {
    super(message);
  }
}

export function useMcpSignInRelay(serverId: string) {
  const { t, sourceText, errorMessage } = useText();
  const { mcpSignInRelay } = useMobileWorkspaceActions();
  const retry = useRelayStatusRetry();
  const [state, setState] = useState<McpSignInRelayState>({ phase: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const activeFlow = useRef<string | null>(null);
  const returnPending = useRef(false);
  const completing = useRef<string | null>(null);
  const stopReturn = useRef<(() => void) | null>(null);
  const loopback = useRef<LoopbackSignInReturn | null>(null);
  const mounted = useRef(true);
  const foreground = useAppForeground();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopReturn.current?.();
      stopReturn.current = null;
      const flowId = activeFlow.current;
      activeFlow.current = null;
      stopLoopback(loopback);
      if (!flowId || returnPending.current) return;
      forgetMcpSignInReturn(flowId);
      void mcpSignInRelay(serverId)
        .cancel(flowId)
        .catch(() => undefined);
    };
  }, [mcpSignInRelay, serverId]);

  const returnByPaste = useCallback(() => {
    if (!loopback.current || !mounted.current) return;
    setState((current) => (current.phase === "signIn" ? { ...current, returnsToApp: false } : current));
  }, []);

  useEffect(() => {
    const target = loopback.current;
    if (!foreground || !target) return;
    void listenForLoopbackReturn(target).then((listening) => {
      if (!listening && loopback.current === target) returnByPaste();
    });
  }, [foreground, returnByPaste]);

  async function takeLoopback(target: LoopbackSignInReturn | null): Promise<boolean> {
    if (!target) return false;
    loopback.current = target;
    const listening = await listenForLoopbackReturn(target);
    if (!listening && loopback.current === target) loopback.current = null;
    return listening;
  }

  async function finish(flowId: string, query: string): Promise<void> {
    if (completing.current === flowId) return;
    completing.current = flowId;
    setError(null);
    setPasting(true);
    try {
      await mcpSignInRelay(serverId).complete(flowId, query);
    } catch (cause) {
      completing.current = null;
      returnByPaste();
      if (!mounted.current) return;
      setError(errorMessage(cause, t("mobile.marketplace.app.connectFailed")));
      setPasting(false);
    }
  }

  function openReturnSession(url: string, pageState: string): void {
    openAuthSessionAsync(url, MOBILE_MCP_SIGN_IN_RETURN)
      .then((result) => {
        if (result.type !== "success") {
          returnByPaste();
          return;
        }
        const query = mcpSignInReturnQuery(result.url);
        if (query === null || new URLSearchParams(query).get("state") !== pageState) {
          if (mounted.current) setError(t("mobile.marketplace.app.pasteInvalid"));
          return;
        }
        deliverMcpSignInReturn(result.url);
      })
      .catch(() => {
        returnByPaste();
        if (mounted.current) setError(t("mobile.marketplace.app.openFailed"));
      });
  }

  function awaitReturn(flowId: string, pageState: string, followUp: boolean): void {
    rememberMcpSignInReturn(serverId, flowId, pageState, followUp);
    stopReturn.current?.();
    stopReturn.current = awaitMcpSignInReturn(pageState, (query) => {
      if (!mounted.current || activeFlow.current !== flowId) return false;
      void finish(flowId, query);
      return true;
    });
  }

  async function signIn(config: McpServerConfig, followUp = false): Promise<void> {
    setError(null);
    const relay = mcpSignInRelay(serverId);
    const flowId = await relay.start(config);
    activeFlow.current = flowId;
    returnPending.current = false;
    completing.current = null;
    try {
      setState({ phase: "waiting", flowId });
      let opened = false;
      retry.reset();
      while (mounted.current && activeFlow.current === flowId) {
        const status = await relay.status(flowId).catch((cause: unknown) => {
          if (retry.failedTooLong()) throw cause;
          return null;
        });
        if (!status) {
          await pause();
          continue;
        }
        retry.reset();
        if (status.result) {
          activeFlow.current = null;
          if (status.result.error)
            throw new McpSignInResultError(sourceText(status.result.error), matchingSourceKeys(status.result.error)[0]);
          return;
        }
        if (!opened && status.authorizeUrl) {
          const page = relayPage(status.authorizeUrl);
          if ("error" in page) throw new Error(t(page.error));
          opened = true;
          const toApp = relay.hostedReturn && page.state !== null && returnsToApp(page.url);
          const takesReturn = toApp || (await takeLoopback(loopbackReturn(page.url)));
          if (!mounted.current || activeFlow.current !== flowId) continue;
          setState({
            phase: "signIn",
            flowId,
            url: page.url,
            state: page.state,
            paste: page.paste,
            returnsToApp: takesReturn,
            openedInApp: takesReturn,
          });
          if (takesReturn && page.state !== null) {
            returnPending.current = toApp;
            awaitReturn(flowId, page.state, followUp);
            openReturnSession(page.url, page.state);
          } else await Linking.openURL(page.url).catch(() => setError(t("mobile.marketplace.app.openFailed")));
        }
        await pause();
      }
      throw new Error(sourceText(hostText("error.mcp.relayEnded")));
    } catch (cause) {
      if (activeFlow.current === flowId) {
        activeFlow.current = null;
        await relay.cancel(flowId).catch(() => undefined);
      }
      throw cause;
    } finally {
      stopLoopback(loopback);
      if (mounted.current) {
        stopReturn.current?.();
        stopReturn.current = null;
        forgetMcpSignInReturn(flowId);
        setState({ phase: "idle" });
        setPasting(false);
      }
    }
  }

  async function paste(address: string) {
    if (state.phase !== "signIn") {
      setError(sourceText(hostText("error.mcp.relayEnded")));
      return;
    }
    const query = relayCallbackQuery(address, state.state);
    if (query === null) {
      setError(t("mobile.marketplace.app.pasteInvalid"));
      return;
    }
    if (pasting) return;
    await finish(state.flowId, query);
  }

  function reopen() {
    if (state.phase !== "signIn") return;
    setError(null);
    if (state.returnsToApp && state.state !== null) {
      openReturnSession(state.url, state.state);
      return;
    }
    stopLoopback(loopback);
    void Linking.openURL(state.url).catch(() => setError(t("mobile.marketplace.app.openFailed")));
  }

  return { state, error, setError, mounted, pasting, signIn, paste, reopen };
}
