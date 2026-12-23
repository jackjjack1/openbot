import { Show } from "solid-js";
import { DOWNLOAD_PLATFORMS } from "../../lib/download-platforms";
import { createOpenAppFallback, OpenAppFallbackDialog } from "../transactional/OpenAppFallback";
import type { OpenAppFallbackText } from "../transactional/page-text";
import { Button } from "../ui/button";

export interface PluginOpenButtonsProps {
  href: string;
  label: string;
  browserHref?: string;
  downloadCopy: string;
  text?: PluginOpenButtonsText;
}

export interface PluginOpenButtonsText {
  browser: string;
  notOpened: string;
  dismiss: string;
  download: (platform: string) => string;
}

const ENGLISH_TEXT: PluginOpenButtonsText = {
  browser: "Open in browser",
  notOpened: "Nothing opened?",
  dismiss: "Not now",
  download: (platform) => `Download for ${platform}`,
};

export function PluginOpenButtons(props: PluginOpenButtonsProps) {
  const fallback = createOpenAppFallback();
  const text = () => props.text ?? ENGLISH_TEXT;
  const fallbackText = (): OpenAppFallbackText => ({
    title: text().notOpened,
    body: props.downloadCopy,
    dismiss: text().dismiss,
    download: {
      macos: text().download(DOWNLOAD_PLATFORMS.macos.label),
      windows: text().download(DOWNLOAD_PLATFORMS.windows.label),
      linux: text().download(DOWNLOAD_PLATFORMS.linux.label),
    },
  });

  return (
    <div>
      <div class="plugin-actions-row">
        <Button href={props.href} variant="primary" size="lg" icon="open" onClick={fallback.arm}>
          {props.label}
        </Button>
        <Show when={props.browserHref}>
          {(href) => (
            <Button href={href()} variant="secondary" size="lg" icon="arrow-right">
              {text().browser}
            </Button>
          )}
        </Show>
      </div>

      <OpenAppFallbackDialog fallback={fallback} text={fallbackText()} />
    </div>
  );
}
