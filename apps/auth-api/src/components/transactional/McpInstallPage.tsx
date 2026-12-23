import { AppLogo } from "@openbot/brand";
import {
  createOpenBotMcpInstallUrl,
  createWebAppMcpInstallPath,
  type McpInstallRequest,
  type McpInstallServer,
} from "@openbot/contracts/mcp-install-links";
import { createSignal, For, Match, onCleanup, Switch } from "solid-js";
import { Button } from "../ui/button";
import { createOpenAppFallback, OpenAppFallbackDialog } from "./OpenAppFallback";
import type { McpInstallText } from "./page-text";
import { TransactionalPage } from "./TransactionalPage";

const TITLE_ID = "mcp-install-title";
const MANUAL_TITLE_ID = "mcp-install-manual-title";
const COPIED_FOR_MS = 2_000;

export function McpInstallPage(props: { request: McpInstallRequest; lang: string; text: McpInstallText }) {
  return (
    <TransactionalPage titleId={TITLE_ID} lang={props.lang}>
      <AppLogo variant="production" animation="blink" class="join-card-logo" />
      <p class="join-card-eyebrow">{props.text.eyebrow}</p>
      <Switch>
        <Match when={props.request.status === "ready" && props.request.server}>
          {(server) => <McpInstallReady server={server()} text={props.text} />}
        </Match>
        <Match when={props.request.status === "refused" && props.request.reason}>
          {(reason) => (
            <>
              <h1 id={TITLE_ID}>{props.text.refusedTitle}</h1>
              <p class="join-card-error" role="alert">
                {props.text.refused[reason()]}
              </p>
            </>
          )}
        </Match>
      </Switch>
    </TransactionalPage>
  );
}

function McpInstallReady(props: { server: McpInstallServer; text: McpInstallText }) {
  const fallback = createOpenAppFallback();
  const config = () => JSON.stringify({ type: "http", url: props.server.url });
  return (
    <>
      <h1 id={TITLE_ID}>{props.text.title}</h1>
      <p class="join-card-copy">{props.text.intro}</p>
      <dl class="mcp-install-facts">
        <div>
          <dt>{props.text.name}</dt>
          <dd>{props.server.name}</dd>
        </div>
        <div>
          <dt>{props.text.serverUrl}</dt>
          <dd class="mcp-install-url">{props.server.url}</dd>
        </div>
      </dl>
      <div class="join-card-actions">
        <Button
          href={createOpenBotMcpInstallUrl(props.server)}
          variant="primary"
          size="lg"
          icon="open"
          onClick={fallback.arm}
        >
          {props.text.openApp}
        </Button>
        <Button href={createWebAppMcpInstallPath(props.server)} variant="secondary" size="lg" icon="arrow-right">
          {props.text.openWeb}
        </Button>
      </div>
      <p class="join-card-note">{props.text.webHint}</p>
      <section class="mcp-install-manual" aria-labelledby={MANUAL_TITLE_ID}>
        <h2 id={MANUAL_TITLE_ID}>{props.text.manualTitle}</h2>
        <ol class="mcp-install-steps">
          <For each={props.text.steps}>{(step) => <li>{step}</li>}</For>
        </ol>
        <p class="mcp-install-config-label">{props.text.config}</p>
        <p class="mcp-return-address">{config()}</p>
        <CopyConfigButton config={config()} text={props.text} />
      </section>
      <OpenAppFallbackDialog fallback={fallback} text={props.text.openAppFallback} />
    </>
  );
}

function CopyConfigButton(props: { config: string; text: McpInstallText }) {
  const [copied, setCopied] = createSignal(false);
  let reset: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(reset));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.config);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(reset);
    reset = setTimeout(() => setCopied(false), COPIED_FOR_MS);
  };
  return (
    <button
      type="button"
      class="landing-button landing-button-secondary landing-button-sm mcp-install-copy"
      onClick={copy}
    >
      <span aria-live="polite">{copied() ? props.text.copied : props.text.copyConfig}</span>
    </button>
  );
}
