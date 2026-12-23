import { Show } from "solid-js";
import type { AgentProfile } from "../../data";
import { useText } from "../../text";
import { MarkdownMessageText } from "./MarkdownMessageText";

export interface MarkdownFilePreviewProps {
  body: string;
  agents: AgentProfile[];
  truncated?: boolean;
  class?: string;
  renderedClass: string;
  truncatedClass: string;
  selectionQuoteId?: string | undefined;
  onSelectAgent: (agentId: string) => void;
  onOpenLink: (url: string) => void;
  onOpenSharedFile: (path: string, asWritten?: string, cutPath?: string) => void;
  onOpenWorkspaceFile?: ((path: string) => void) | undefined;
  remoteContent?: boolean | undefined;
}

const TRUNCATED_AFTER = 1_000_000;

export function MarkdownFilePreview(props: MarkdownFilePreviewProps) {
  const { t, format } = useText();

  return (
    <div class={`markdown-file-preview${props.class ? ` ${props.class}` : ""}`}>
      <article class={props.renderedClass} data-selection-file-quote={props.selectionQuoteId}>
        <MarkdownMessageText
          document
          body={props.body}
          agents={props.agents}
          attachments={[]}
          citations={[]}
          showCitationFooter={false}
          onSelectAgent={props.onSelectAgent}
          onOpenLink={props.onOpenLink}
          onOpenSharedFile={props.onOpenSharedFile}
          onOpenWorkspaceFile={props.onOpenWorkspaceFile}
          remoteContent={props.remoteContent}
        />
      </article>
      <Show when={props.truncated}>
        <p class={props.truncatedClass}>{t("preview.truncated", { limit: format.number(TRUNCATED_AFTER) })}</p>
      </Show>
    </div>
  );
}
