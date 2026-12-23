import { type VaultItemKind, type VaultSaveInput, vaultExpiryText } from "@openbot/contracts/ipc";
import {
  type ConversationUiBlock,
  isSecretFormField,
  UI_API_KEY_SCOPE_FIELD_ID,
  UI_BLOCK_SUBMIT_ACTION_ID,
  UI_VAULT_SECRET_FIELDS,
  type UiBlockResponse,
  type UiBlockState,
  uiBlockAnswersFromResponse,
  uiBlockFallbackQuestions,
  uiBlockOutcomeText,
  uiConfirmAnswersWithPreview,
} from "@openbot/contracts/ui-blocks";
import { localizeGmailSendCard } from "@openbot/i18n/source";
import { HealthRequestCard } from "@openbot/ui/features/conversation/HealthRequestCard";
import { MarkdownMessageText } from "@openbot/ui/features/conversation/MarkdownMessageText";
import { UiBlockingBlock } from "@openbot/ui/features/conversation/ui-blocks/UiBlockingBlock";
import { ignoreEarlyPointerAnswers } from "@openbot/ui/features/conversation/ui-blocks/ui-block-support";
import type { VaultRequestScope } from "@openbot/ui/features/vault/VaultPanel";
import { VaultRequestCard } from "@openbot/ui/features/vault/VaultRequestCard";
import { useText } from "@openbot/ui/text";
import { createMemo, createSignal, onCleanup, Show } from "solid-js";
import type { ConversationProps, PromptAnswer } from "./conversation-types";

export interface UiBlockPromptProps extends Pick<ConversationProps, "agents"> {
  block: ConversationUiBlock;
  agentId?: string | undefined;
  onSelectAgent: (agentId: string) => void;
  onOpenLink: (url: string) => void;
  onAnswer?: PromptAnswer | undefined;
  canEditPreview?: boolean | undefined;
  answersAsMember?: boolean | undefined;
  onUnsentPreviewChange?: ((text: string | undefined) => void) | undefined;
  confirmingActionId?: string | undefined;
  onConfirmingChange?: ((actionId: string | undefined) => void) | undefined;
  onUnsavedKeyChange?: ((save: (() => Promise<boolean>) | undefined) => void) | undefined;
  onAnswered?: (() => void) | undefined;
  elementRef?: ((element: HTMLElement | undefined) => void) | undefined;
}

function vaultFormValues(input: VaultSaveInput): Record<string, string> {
  switch (input.kind) {
    case "login":
      return { website: input.website, username: input.username, password: input.password ?? "" };
    case "card":
      return {
        label: input.label,
        nameOnCard: input.nameOnCard,
        number: input.number ?? "",
        expiry: vaultExpiryText(input.expMonth, input.expYear),
        securityCode: input.securityCode ?? "",
      };
    case "contact": {
      const { kind: _kind, id: _id, agents: _agents, ...fields } = input;
      return fields;
    }
    case "apiKey":
      return {};
  }
}

interface ApiKeyRequest {
  keyFieldId: string;
  name: string;
  placeholder: string | undefined;
  submit: string | undefined;
  scope: VaultRequestScope;
}

function apiKeyRequestOf(block: ConversationUiBlock): ApiKeyRequest | undefined {
  const spec = block.spec;
  if (!block.apiKey || spec.type !== "form") return undefined;
  const key = spec.fields.find(isSecretFormField);
  const scope = spec.fields.find((field) => field.id === UI_API_KEY_SCOPE_FIELD_ID);
  if (!key || (scope?.kind !== "segmented" && scope?.kind !== "select")) return undefined;
  const [first] = scope.options;
  if (first === undefined) return undefined;
  return {
    keyFieldId: key.id,
    name: key.label ?? key.id,
    placeholder: "placeholder" in key ? key.placeholder : undefined,
    submit: spec.submit,
    scope: { label: scope.label ?? scope.id, options: scope.options, value: scope.value ?? first },
  };
}

type Submission = { phase: "sending" } | { phase: "failed"; message: string } | { phase: "sent"; state: UiBlockState };

function createSubmission(props: UiBlockPromptProps) {
  const { t, errorMessage } = useText();
  const [submission, change] = createSignal<Submission>();
  const current = () => {
    const host = props.block.state;
    const local = submission();
    return host.status === "pending" && local?.phase === "sent" ? local.state : host;
  };
  const error = () => {
    const result = submission();
    return result?.phase === "failed" ? result.message : undefined;
  };
  const busy = () => submission()?.phase === "sending";
  let sending = false;
  async function send(answers: Parameters<PromptAnswer>[0], state: UiBlockState, vault = false) {
    if (sending || !props.onAnswer || current().status !== "pending") return;
    sending = true;
    change({ phase: "sending" });
    let failure: unknown;
    let accepted = false;
    try {
      accepted = await props.onAnswer(answers, {
        onError(cause) {
          failure = cause;
        },
      });
    } catch (cause) {
      failure = cause;
    } finally {
      sending = false;
    }
    if (accepted) {
      change({ phase: "sent", state });
      props.onAnswered?.();
      return;
    }
    const fallback = t("uiBlock.error.answerFailed");
    if (vault) {
      change(undefined);
      throw failure ?? new Error(fallback);
    }
    change({ phase: "failed", message: failure === undefined ? fallback : errorMessage(failure, fallback) });
  }
  return { current, busy, error, send };
}

export function UiBlockPrompt(props: UiBlockPromptProps) {
  const { format, sourceText, locale } = useText();
  const shownSpec = createMemo(() =>
    props.block.spec.type === "confirm" ? localizeGmailSendCard(props.block.spec, locale()) : props.block.spec,
  );
  const { current, busy, error, send } = createSubmission(props);
  const register = (element: HTMLElement | undefined) => {
    if (element) ignoreEarlyPointerAnswers(element, () => state().status === "pending");
    props.elementRef?.(element);
  };
  onCleanup(() => register(undefined));
  const state = createMemo(() => {
    const snapshot = current();
    if (snapshot.status === "answered" && snapshot.response) {
      const outcome = uiBlockOutcomeText(shownSpec(), snapshot.response, format.list);
      if (outcome.trim()) return { ...snapshot, outcome };
    }
    if (snapshot.status === "closed" && snapshot.outcome) return { ...snapshot, outcome: sourceText(snapshot.outcome) };
    return snapshot;
  });
  let previewDraft: string | undefined;
  const unsentPreview = () => {
    const spec = props.block.spec;
    return spec.type === "confirm" && previewDraft?.trim() && previewDraft !== spec.preview ? previewDraft : undefined;
  };

  function changePreviewDraft(draft: string | undefined): void {
    previewDraft = draft;
    props.onUnsentPreviewChange?.(unsentPreview());
  }

  async function respond(response: UiBlockResponse, preview?: string) {
    const answers = uiConfirmAnswersWithPreview(props.block.spec, response, preview);
    props.onUnsentPreviewChange?.(undefined);
    await send(answers, { response, status: "answered" });
    if (current().status === "pending") props.onUnsentPreviewChange?.(unsentPreview());
  }

  function skip() {
    const cancelled: Parameters<PromptAnswer>[0] = {};
    for (const { id } of uiBlockFallbackQuestions(props.block.spec)) cancelled[id] = [];
    void send(cancelled, { status: "closed" });
  }
  const decline = () => (props.onAnswer ? skip : undefined);
  const apiKeyRequest = createMemo(() => apiKeyRequestOf(props.block));

  const prefill = () => {
    const apiKey = apiKeyRequest();
    if (apiKey) return { name: apiKey.name };
    const spec = props.block.spec;
    if (spec.type !== "form") return {};
    return Object.fromEntries(
      spec.fields.flatMap((field) => (field.kind === "text" && field.value ? [[field.id, field.value]] : [])),
    );
  };

  function itemAnswer(input: VaultSaveInput, scope: string | undefined): [Record<string, string>, readonly string[]] {
    const apiKey = apiKeyRequest();
    if (apiKey && input.kind === "apiKey")
      return [
        { [apiKey.keyFieldId]: input.key ?? "", [UI_API_KEY_SCOPE_FIELD_ID]: scope ?? apiKey.scope.value },
        [apiKey.keyFieldId],
      ];
    return [vaultFormValues(input), UI_VAULT_SECRET_FIELDS];
  }

  async function saveVaultItem(input: VaultSaveInput, scope?: string): Promise<void> {
    const answer = props.onAnswer;
    if (!answer || state().status !== "pending") return;
    const [answerValues, secrets] = itemAnswer(input, scope);
    const values = Object.fromEntries(Object.entries(answerValues).filter(([, value]) => value !== ""));
    const response: UiBlockResponse = { actionId: UI_BLOCK_SUBMIT_ACTION_ID, values };
    const kept = Object.fromEntries(Object.entries(values).filter(([id]) => !secrets.includes(id)));
    await send(
      uiBlockAnswersFromResponse(props.block.spec, response),
      {
        status: "answered",
        response: { actionId: response.actionId, values: kept },
      },
      true,
    );
  }
  const vaultRequest = (): VaultItemKind | undefined =>
    props.block.vault?.kind ?? (apiKeyRequest() ? "apiKey" : undefined);

  return (
    <Show when={props.block.health} fallback={vaultOrBlockCard()}>
      {(health) => (
        <HealthRequestCard
          title={props.block.spec.title ?? ""}
          request={health()}
          status={state().status}
          outcome={state().outcome}
          busy={busy()}
          error={error()}
          onDecline={decline()}
          elementRef={register}
        />
      )}
    </Show>
  );

  function vaultOrBlockCard() {
    return (
      <Show when={vaultRequest()} fallback={uiBlockCard()}>
        {(kind) => (
          <VaultRequestCard
            kind={kind()}
            title={props.block.spec.title ?? ""}
            agentName={props.agents.find((agent) => agent.id === props.agentId)?.name}
            prefill={prefill()}
            scope={apiKeyRequest()?.scope}
            keyPlaceholder={apiKeyRequest()?.placeholder}
            submitLabel={apiKeyRequest()?.submit}
            status={state().status}
            closedOutcome={state().outcome}
            saved={props.block.vault?.saved}
            values={state().response?.values}
            error={error()}
            busy={busy()}
            onSave={props.onAnswer ? saveVaultItem : undefined}
            onSkip={decline()}
            onUnsavedKeyChange={props.onUnsavedKeyChange}
            elementRef={register}
          />
        )}
      </Show>
    );
  }

  function renderPreview(body: string) {
    const links = {
      get agents() {
        return props.agents;
      },
      get onSelectAgent() {
        return props.onSelectAgent;
      },
      get onOpenLink() {
        return props.onOpenLink;
      },
    };
    return (
      <div class="message-markdown">
        <MarkdownMessageText {...links} imagesAsLinks body={body} />
      </div>
    );
  }

  function uiBlockCard() {
    return (
      <UiBlockingBlock
        spec={shownSpec()}
        state={state()}
        busy={busy()}
        error={error()}
        disabled={!props.onAnswer}
        onRespond={respond}
        canEditPreview={props.canEditPreview}
        refusedActionIds={props.answersAsMember ? props.block.adminActionIds : undefined}
        onPreviewDraftChange={changePreviewDraft}
        confirmingActionId={props.confirmingActionId}
        onConfirmingChange={props.onConfirmingChange}
        onSkip={decline()}
        elementRef={register}
        renderPreview={renderPreview}
      />
    );
  }
}
