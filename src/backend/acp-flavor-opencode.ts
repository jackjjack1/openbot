import { RequestError, type SessionUpdate } from "@agentclientprotocol/sdk";
import { isFreeOpencodeModel } from "@openbot/contracts/ipc";
import { type SourceMessages, sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger } from "@openbot/logging";
import type { CauseCode } from "@openbot/telemetry";
import { userErrorMessage } from "@openbot/user-errors";
import {
  type AcpConnectionFailure,
  type AcpContextUse,
  type AcpCustomEndpoint,
  type AcpFlavor,
  type AcpProviderRefusal,
  type AcpRetryCause,
  shownFailureDetail,
} from "./acp-flavor";
import { acpToolPlanSteps } from "./agent/plan-updates";
import {
  isContextTooSmallFailure,
  isImageCountDiagnostic,
  isImageTooLargeDiagnostic,
  isImageTooSmallDiagnostic,
  isRequestBodyLimitDiagnostic,
  isUnreadableContentDiagnostic,
  isUsageLimitDiagnostic,
  requestOverTokensPerMinute,
  unreadableContentDiagnostic,
} from "./agent/provider-diagnostics";
import { isRecord, type ThreadItem } from "./protocol";

const logger = createOpenBotLogger("acp-client");

function isOpenCodeTimeoutRetry(update: SessionUpdate): boolean {
  if (update.sessionUpdate !== "session_info_update" || !isRecord(update._meta)) return false;
  if (!("opencode/retry" in update._meta)) return false;
  const retry = update._meta["opencode/retry"];
  if (retry === null) return true;
  return isRecord(retry) && isRecord(retry.error) && /\btimed out\b/iu.test(String(retry.error.message ?? ""));
}

const CODE_MODE_SHELL_CALL = /\btools\s*(?:\.\s*shell|\[\s*["'`]shell["'`]\s*\])\s*\(/u;

function runsOpenCodeCommand(step: ThreadItem): boolean {
  if (step.status !== "in_progress") return false;
  if (step.toolKind === "execute") return true;
  if (step.name !== "execute" || !isRecord(step.arguments)) return false;
  return typeof step.arguments.code === "string" && CODE_MODE_SHELL_CALL.test(step.arguments.code);
}

const OPENCODE_HEADER_WAIT_MS = 300_000;

const OPENCODE_LONG_HEADER_WAIT_MS = 600_000;

const OPENCODE_LONG_HEADER_MODELS = ["gemini", "deepseek"];

function openCodeHeaderWaitFactor(modelId: string | null): number {
  const parts = modelId?.toLowerCase().split("/") ?? [];
  return parts.some((part) => OPENCODE_LONG_HEADER_MODELS.some((prefix) => part.startsWith(prefix)))
    ? OPENCODE_LONG_HEADER_WAIT_MS / OPENCODE_HEADER_WAIT_MS
    : 1;
}

function openCodeFinishedCompaction(update: SessionUpdate): string | null {
  if (update.sessionUpdate !== "session_info_update" || !isRecord(update._meta)) return null;
  const compaction = update._meta["opencode/compaction"];
  if (!isRecord(compaction) || compaction.status !== "completed") return null;
  return typeof compaction.messageId === "string" && compaction.messageId ? compaction.messageId : null;
}

function isOpenCodeAttemptRetry(update: SessionUpdate): boolean {
  if (update.sessionUpdate !== "session_info_update" || !isRecord(update._meta)) return false;
  const retry = update._meta["opencode/retry"];
  return isRecord(retry) && typeof retry.attempt === "number";
}

const OPENCODE_RETRY_CAUSES: ReadonlyMap<string, AcpRetryCause> = new Map([
  ["provider.internal", "serverError"],
  ["provider.timeout", "serverError"],
  ["provider.transport", "unreachable"],
  ["provider.rate-limit", "rateLimited"],
]);

const TEXT_TOOL_CALL_TAG = String.raw`(?:[\w.-]+:|[|｜]DSML[|｜])?(?:function_calls?|tool_calls?|invoke|execute)`;
const TEXT_TOOL_CALL_ENDING = new RegExp(
  String.raw`(?:^|\n)[ \t]*(?:<${TEXT_TOOL_CALL_TAG}\b[^>]*>[\s\S]*</${TEXT_TOOL_CALL_TAG}>|<｜tool▁calls▁begin｜>[\s\S]*<｜tool▁calls▁end｜>|\[Assistant tool call\]:[ \t]*[\w.-]+\([\s\S]*\))\s*$`,
  "u",
);

const JSON_TOOL_CALL_OPENINGS = ["", "```", "```json"].flatMap((fence) =>
  ['{"function":', '{"name":', '{"arguments":'].map((key) => `${fence}${key}`),
);
const JSON_FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/u;

function mayStartJsonToolCall(prefix: string): boolean {
  const compact = prefix.replace(/\s+/gu, "");
  return JSON_TOOL_CALL_OPENINGS.some((opening) => opening.startsWith(compact) || compact.startsWith(opening));
}

function isJsonToolCall(answer: string): boolean {
  const trimmed = answer.trim();
  const body = JSON_FENCE.exec(trimmed)?.[1] ?? trimmed;
  if (!body.startsWith("{")) return false;
  let call: unknown;
  try {
    call = JSON.parse(body);
  } catch {
    return false;
  }
  if (!isRecord(call) || Object.keys(call).length !== 2) return false;
  const name = "function" in call ? call.function : call.name;
  return (
    typeof name === "string" && name.trim() !== "" && (isRecord(call.arguments) || typeof call.arguments === "string")
  );
}

const OPENCODE_OUT_OF_MEMORY = /\bout of memory\b|\binsufficient memory\b|\bmemory limit exceeded\b/iu;

const CONNECTION_FAILURES = [
  ["certificate", /\bcertificate\b|_CERT\b|\bCERT_|SELF_SIGNED|UNABLE_TO_VERIFY_LEAF_SIGNATURE/iu],
  ["notFound", /\bENOTFOUND\b/u],
  ["refused", /\bECONNREFUSED\b|\bConnectionRefused\b|\bECONNRESET\b|\bsocket hang up\b/u],
] as const satisfies readonly (readonly [AcpConnectionFailure, RegExp])[];

function connectionFailure(message: string): AcpConnectionFailure {
  return CONNECTION_FAILURES.find(([, pattern]) => pattern.test(message))?.[0] ?? "unknown";
}

const ENDPOINT_CONNECTION_FAILURE = {
  notFound: "error.provider.customEndpointNotFound",
  refused: "error.provider.customEndpointRefused",
  certificate: "error.provider.customEndpointCertificate",
  unknown: "error.provider.customEndpointUnreachable",
} as const satisfies Record<AcpConnectionFailure, keyof SourceMessages>;

function openCodeRetryUpdate(
  update: SessionUpdate,
): { attempt: number; cause: AcpRetryCause; connection?: AcpConnectionFailure } | null {
  if (update.sessionUpdate !== "session_info_update" || !isRecord(update._meta)) return null;
  const retry = update._meta["opencode/retry"];
  if (!isRecord(retry) || !isRecord(retry.error) || typeof retry.attempt !== "number") return null;
  const type = retry.error.type;
  const cause = typeof type === "string" ? OPENCODE_RETRY_CAUSES.get(type) : undefined;
  if (cause === undefined) return null;
  const message = String(retry.error.message ?? "");
  const attempt = Math.max(1, retry.attempt - 1);
  if (cause === "unreachable") return { attempt, cause, connection: connectionFailure(message) };
  return { attempt, cause: cause === "serverError" && OPENCODE_OUT_OF_MEMORY.test(message) ? "outOfMemory" : cause };
}

export function isOpenCodeStarting(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.code === -32603 &&
    isRecord(error.data) &&
    error.data.errorName === "ServiceUnavailableError"
  );
}

function isOpenCodeServiceFailure(error: unknown): boolean {
  return error instanceof RequestError && error.code === -32603 && /\bOpenCode service failure\b/.test(error.message);
}

const OPENCODE_PROMPT_MEDIA_BASE64_BYTES = 8 * 1024 * 1024;

const OPENCODE_LOADING_REFUSAL_MS = 4_000;

export const OPENCODE_INTERNAL_FAILURE = "Internal error: Internal service failure";

export function isOpenCodeInternalFailure(error: unknown): boolean {
  return error instanceof RequestError && error.code === -32603 && error.message === OPENCODE_INTERNAL_FAILURE;
}

const OPENCODE_STORAGE_FAILURE = /\bFailed to execute statement\b|\bdatabase is locked\b/u;
const OPENCODE_CREDENTIALS_REJECTED =
  /invalid api key|api key not valid|unauthori[sz]ed|token refresh failed|authentication failed/i;

function isOpenCodeStorageFailure(error: unknown, pattern = OPENCODE_STORAGE_FAILURE): boolean {
  if (!(error instanceof RequestError) || error.code !== -32603) return false;
  const data = isRecord(error.data) ? error.data : {};
  if (data.errorName !== undefined && data.errorName !== "unknown") return false;
  if (pattern.test(error.message)) return true;
  return typeof data.details === "string" && pattern.test(data.details);
}

function isOpenCodeEventTooLarge(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.code === -32603 &&
    isRecord(error.data) &&
    error.data.errorName === "SseError"
  );
}

function isOpenCodeServerLost(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.code === -32603 &&
    isRecord(error.data) &&
    error.data.errorName === "ServerUnavailable"
  );
}

const SIGN_IN_REQUIRED =
  /\b(?:authentication|authorization|(?<!\bno )api[ _-]?key)(?: is)? required\b|\brequires an api[ _-]?key\b|\bmissing (?:api[ _-]?key|authentication|authorization)\b|\bno api[ _-]?key (?:found|passed|provided|supplied)\b|\bunauth(?:ori[sz]ed|enticated)\b/iu;

function isKeylessEndpointRefusal(error: unknown, endpoint: AcpCustomEndpoint | null): boolean {
  if (!endpoint || endpoint.hasCredentials) return false;
  if (!(error instanceof RequestError) || error.code !== -32603 || !isRecord(error.data)) return false;
  const { errorName, status } = error.data;
  if (errorName === "provider.auth") return true;
  return errorName === "provider.quota" && status === 402 && SIGN_IN_REQUIRED.test(error.message);
}

const ENDPOINT_REFUSAL_ROOM = 125;

const OPENCODE_STATUS_PREFIX = /^Provider request failed with HTTP \d{3}: /u;

const NO_REFUSAL_REASON = /^(?:$|<|[{[]|Provider request failed with HTTP \d{3}\b)/u;

function endpointRefusal(provider: string, savedReason: string): string {
  const withoutReason = sourceText("error.provider.customEndpointAccessRefused", { provider });
  const reason = savedReason.replace(/\s+/gu, " ").trim().replace(OPENCODE_STATUS_PREFIX, "");
  if (NO_REFUSAL_REASON.test(reason)) return withoutReason;
  const withReason = sourceText("error.provider.customEndpointRefusalReason", {
    provider,
    detail: shownFailureDetail(reason, ENDPOINT_REFUSAL_ROOM - provider.length),
  });
  return userErrorMessage(withReason, withoutReason) === withReason ? withReason : withoutReason;
}

function openCodeAuthRequired(
  error: unknown,
  model: string | null,
  endpoint: AcpCustomEndpoint | null,
  savedKey: boolean,
  providerKeyStored: (provider: string) => boolean,
  refusal: () => AcpProviderRefusal | null,
  savedKeyShadowed: () => boolean,
  redact: (text: string) => string,
): string | null {
  if (!(error instanceof RequestError)) return null;
  if (error.code !== -32000 && !isKeylessEndpointRefusal(error, endpoint)) return null;
  if (endpoint)
    return endpoint.hasCredentials
      ? endpointRefusal(endpoint.name, redact(refusal()?.reason ?? ""))
      : sourceText("error.provider.customEndpointKeyMissing", { provider: endpoint.name });
  if (model?.toLowerCase().startsWith("opencode/") && isFreeOpencodeModel(model, model))
    return sourceText("error.provider.opencodeFreeModelRefused");
  if (savedKey) {
    if (refusal()?.status === 403) return sourceText("error.provider.opencodeGoRequestRefused");
    return sourceText(
      savedKeyShadowed() ? "error.provider.opencodeOwnGoKeyRefused" : "error.provider.opencodeKeyRefused",
    );
  }
  const provider = model?.includes("/") ? model.slice(0, model.indexOf("/")) : "";
  if (!provider) return sourceText("error.provider.opencodeAuthRequiredUnknown");
  if (provider.toLowerCase() === "opencode-go" || !providerKeyStored(provider))
    return sourceText("error.provider.opencodeAuthRequired", { provider });
  if (refusal()?.status === 401) return sourceText("error.provider.opencodeProviderKeyRefused", { provider });
  return sourceText("error.provider.opencodeProviderRefused", { provider });
}

const NVIDIA_MODEL_NOT_SERVED = /\bFunction '[^']*': Not found for account\b/u;
const NVIDIA_MODEL_DEGRADED = /\bDEGRADED function cannot be invoked\b/iu;
const NVIDIA_SAFETY_SCREENING = /\binput rejected by content safety screening\b/iu;

function isOpenCodeSafetyRefusal(error: unknown): boolean {
  return (
    error === "refusal" ||
    (error instanceof RequestError && error.code === -32603 && NVIDIA_SAFETY_SCREENING.test(error.message))
  );
}

function isReasoningEffortRefusal(error: unknown): boolean {
  if (!(error instanceof RequestError) || error.code !== -32603) return false;
  return (
    /\b(?:reasoning|thinking)[_ .]?effort\b/iu.test(error.message) &&
    /\b(?:does not support|doesn't support|not supported|unsupported|unrecognized|unknown|unexpected|invalid|not allowed|not permitted|must be|should be|expected)\b/iu.test(
      error.message,
    )
  );
}

const TOOL_LOOP_REFUSED = /\brecursive JSON schemas are not (?:currently )?supported\b/iu;

function isToolLoopRefusal(error: unknown): boolean {
  return error instanceof RequestError && error.code === -32603 && TOOL_LOOP_REFUSED.test(error.message);
}

const OPENCODE_REQUEST_FAILURES = [
  [
    "error.provider.opencodeBilling",
    /\bno payment method\b|\binsufficient (?:account )?(?:funds|balance)\b|\bpayment required\b/iu,
  ],
  ["error.provider.opencodeRateLimited", /\brate[ _-]?limit|\btoo many requests\b/iu],
  ["error.provider.opencodeInvalidUpload", /\binvalid upload request\b/iu],
  ["error.provider.opencodeModelUnavailable", /\bmodel[_ ]not[_ ]found\b|\bmodel_not_supported\b|不支持模型/iu],
  [
    "error.provider.opencodeProviderFailed",
    /\binternal server error\b|\bservice unavailable\b|\bendpoint is unavailable\b|\bbad gateway\b|\bgateway time-?out\b|\boverloaded\b|\bupstream request failed\b/iu,
  ],
  [
    "error.provider.opencodeNetwork",
    /\b(?:cannot|unable to|could not) connect\b|\bfetch failed\b|\bfailed to fetch\b|\bgetaddrinfo\b|\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT)\b|\bsocket hang up\b/iu,
  ],
] as const satisfies readonly (readonly [keyof SourceMessages, RegExp])[];

const FULL_CONTEXT_MIN_ROOM = 512;

const FULL_CONTEXT_ROOM_SHARE = 0.02;

function filledContextWindow(use: AcpContextUse | null): boolean {
  if (!use) return false;
  return use.size - use.used < Math.max(FULL_CONTEXT_MIN_ROOM, use.size * FULL_CONTEXT_ROOM_SHARE);
}

function outputLimitFailure(endpoint: AcpCustomEndpoint | null, contextUse: () => AcpContextUse | null): string {
  if (filledContextWindow(contextUse())) return sourceText("error.provider.opencodeContextFull");
  return sourceText(endpoint ? "error.provider.opencodeOutputLimitEndpoint" : "error.provider.opencodeOutputLimit");
}

function savedRefusal(
  refusal: () => AcpProviderRefusal | null,
  type: AcpProviderRefusal["type"],
): AcpProviderRefusal | null {
  const saved = refusal();
  return saved?.type === type ? saved : null;
}

function savedContentRefusal(error: RequestError, refusal: () => AcpProviderRefusal | null): string | null {
  if (!isRecord(error.data) || error.data.errorName !== "provider.invalid-request") return null;
  const body = savedRefusal(refusal, "provider.invalid-request")?.body;
  return body ? unreadableContentDiagnostic(body) : null;
}

function openCodeRequestFailure(
  error: unknown,
  detail: string,
  redact: (text: string) => string,
  log: (text: string) => void,
  endpoint: AcpCustomEndpoint | null,
  contextUse: () => AcpContextUse | null,
  refusal: () => AcpProviderRefusal | null,
): string {
  if (isOpenCodeSafetyRefusal(error)) {
    logger.warn("A model provider's safety rules refused an OpenCode turn.", { detail });
    return sourceText("error.provider.opencodeSafetyBlocked");
  }
  if (!(error instanceof RequestError) || error.code !== -32603) return detail;
  const reason = error.message.replace(/^Internal error:\s*/u, "");
  if (isToolLoopRefusal(error)) {
    logger.warn("An OpenCode model refused the input format of a tool.", { reason: redact(reason) });
    return sourceText("error.provider.opencodeToolFormatRefused");
  }
  if (isRecord(error.data) && error.data.errorName === "provider.free-limit")
    return sourceText("error.provider.opencodeFreeLimit");
  if (/\bapi key has expired\b[\s\S]*\bopencode console\b/iu.test(detail))
    return sourceText("error.provider.opencodeKeyExpired");
  if (isUsageLimitDiagnostic(reason)) return redact(reason);
  if (isImageTooSmallDiagnostic(reason) || isImageTooLargeDiagnostic(reason) || isImageCountDiagnostic(reason))
    return redact(reason);
  if (isUnreadableContentDiagnostic(reason)) {
    log(`OpenCode model refused the chat content: ${reason}`);
    return redact(reason);
  }
  const refusedContent = savedContentRefusal(error, refusal);
  if (refusedContent) {
    logger.warn("An OpenCode model refused the chat content.", { reason: redact(refusedContent) });
    return redact(refusedContent);
  }
  if (isRecord(error.data) && error.data.errorName === "provider.invalid-output")
    return sourceText("error.provider.opencodeIncompleteReply", { detail: shownFailureDetail(redact(reason)) });
  if (isRecord(error.data) && error.data.errorName === "output-limit") return outputLimitFailure(endpoint, contextUse);
  if (/\breasoning start before end\b/u.test(reason)) {
    log(`OpenCode could not read the model's reasoning stream: ${reason}`);
    return sourceText("error.provider.opencodeReasoningOverlap");
  }
  if (OPENCODE_OUT_OF_MEMORY.test(reason)) {
    logger.warn("A model server ran out of memory for an OpenCode request.", { reason: redact(reason) });
    return sourceText("error.provider.opencodeOutOfMemory");
  }
  if (isContextTooSmallFailure(reason)) {
    log(`OpenCode request does not fit the model's context window: ${reason}`);
    return sourceText("error.provider.opencodeContextTooSmall");
  }
  const tokensPerMinute = requestOverTokensPerMinute(reason);
  if (tokensPerMinute) {
    logger.warn("One OpenCode request is larger than the provider's tokens-per-minute limit.", {
      reason: redact(reason),
    });
    return sourceText("error.provider.opencodeTokensPerMinuteTooSmall", tokensPerMinute);
  }
  if (isRequestBodyLimitDiagnostic(reason)) return redact(reason);
  if (NVIDIA_MODEL_NOT_SERVED.test(reason)) {
    log(`The model provider does not serve this model to the account: ${reason}`);
    return sourceText("error.provider.opencodeModelNotServed");
  }
  if (NVIDIA_MODEL_DEGRADED.test(reason))
    return sourceText("error.provider.opencodeProviderFailed", { detail: shownFailureDetail(redact(reason)) });
  const errorName = isRecord(error.data) ? error.data.errorName : undefined;
  const matched = OPENCODE_REQUEST_FAILURES.find(([, pattern]) => pattern.test(reason))?.[0];
  const connection = connectionFailure(reason);
  if (
    endpoint?.host &&
    (matched === "error.provider.opencodeNetwork" || (errorName === "provider.transport" && connection !== "unknown"))
  )
    return sourceText(ENDPOINT_CONNECTION_FAILURE[connection], {
      provider: endpoint.name,
      host: endpoint.host,
      detail: shownFailureDetail(redact(reason)),
    });
  const key =
    matched ??
    (errorName === "provider.internal" || errorName === "provider.unknown"
      ? "error.provider.opencodeProviderFailed"
      : errorName === "provider.no-route"
        ? "error.provider.opencodeModelUnavailable"
        : undefined);
  if (!key) return errorName === "provider.quota" ? redact(reason) : detail;
  return sourceText(key, { detail: shownFailureDetail(redact(reason)) });
}

const OPENCODE_ERROR_CAUSES: Readonly<Record<string, CauseCode>> = {
  "provider.auth": "authentication",
  "provider.rate-limit": "rate_limit",
  "provider.free-limit": "usage_limit",
  "provider.go-limit": "usage_limit",
  "provider.chatgpt-limit": "usage_limit",
  "provider.quota": "usage_limit",
  "provider.budget-limit": "usage_limit",
  "provider.model-budget-limit": "usage_limit",
  "provider.transport": "network",
  "provider.timeout": "timeout",
  "provider.internal": "provider_unavailable",
  "provider.invalid-output": "provider_internal_error",
  "output-limit": "provider_internal_error",
  "provider.invalid-request": "invalid_request",
  "provider.unsupported-operation": "invalid_request",
  "provider.no-route": "model_not_found",
  "permission.rejected": "permission",
  ServiceUnavailableError: "provider_unavailable",
  SseError: "provider_internal_error",
};

const OPENCODE_PLAN_LIMITS: ReadonlySet<string> = new Set(["provider.go-limit", "provider.budget-limit"]);

function isOpenCodePlanLimit(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    isRecord(error.data) &&
    typeof error.data.errorName === "string" &&
    OPENCODE_PLAN_LIMITS.has(error.data.errorName)
  );
}

function openCodeFailureCause(error: unknown, endpoint: AcpCustomEndpoint | null): CauseCode | null {
  if (!(error instanceof RequestError)) return null;
  if (isKeylessEndpointRefusal(error, endpoint)) return "authentication";
  if (isOpenCodeSafetyRefusal(error)) return "content_blocked";
  if (isToolLoopRefusal(error)) return "invalid_request";
  if (NVIDIA_MODEL_NOT_SERVED.test(error.message)) return "model_not_found";
  if (NVIDIA_MODEL_DEGRADED.test(error.message)) return "provider_unavailable";
  if (!isRecord(error.data)) return null;
  const name = error.data.errorName;
  return typeof name === "string" && Object.hasOwn(OPENCODE_ERROR_CAUSES, name)
    ? (OPENCODE_ERROR_CAUSES[name] ?? null)
    : null;
}

export const OPENCODE_ACP_FLAVOR: AcpFlavor = {
  toolPlan: (name, update) =>
    name === "todowrite" && update.status === "completed" ? acpToolPlanSteps(update.rawOutput) : null,
  sessionNotFound: (error, sessionId) =>
    error.code === -32602
      ? isRecord(error.data) &&
        error.data.sessionId === sessionId &&
        (error.message === `Invalid params: session not found: ${sessionId}` ||
          (typeof error.data.cwd === "string" &&
            error.message === `Invalid params: session ${sessionId} does not belong to cwd: ${error.data.cwd}`))
      : null,
  turnFailure: (
    error,
    detail,
    redact,
    log,
    model,
    endpoint,
    savedKey,
    providerKeyStored,
    _label,
    refusal,
    savedKeyShadowed,
    _answer,
    contextUse,
  ) => {
    const authRequired = openCodeAuthRequired(
      error,
      model,
      endpoint,
      savedKey,
      providerKeyStored,
      () => savedRefusal(refusal, "provider.auth"),
      savedKeyShadowed,
      redact,
    );
    if (authRequired) return authRequired;
    if (OPENCODE_CREDENTIALS_REJECTED.test(detail))
      return sourceText("error.provider.opencodeCredentialsRejected", {
        detail: shownFailureDetail(detail.replace(/^RequestError:\s*Internal error:\s*/u, "")),
      });
    if (isOpenCodeEventTooLarge(error)) return sourceText("error.provider.opencodeEventTooLarge");
    if (isOpenCodeServiceFailure(error) || isOpenCodeInternalFailure(error) || isOpenCodeServerLost(error))
      return sourceText("error.provider.opencodeServiceFailure");
    if (isOpenCodeStorageFailure(error)) {
      logger.warn("OpenCode could not write its session storage.", { detail: redact(detail) });
      return sourceText("error.provider.opencodeStorageFailure");
    }
    if (endpoint && isReasoningEffortRefusal(error)) {
      logger.warn("A custom endpoint refused the reasoning effort.", { detail });
      return sourceText("error.provider.customEndpointEffortRefused", { provider: endpoint.name });
    }
    return openCodeRequestFailure(error, detail, redact, log, endpoint, contextUse, refusal);
  },
  failureCause: (error, _answer, endpoint) => openCodeFailureCause(error, endpoint),
  planLimit: isOpenCodePlanLimit,
  continuesAfterWork: (error) =>
    error instanceof RequestError && isRecord(error.data) && error.data.errorName === "output-limit",
  serverLost: isOpenCodeServerLost,
  startUnreachable: (error) =>
    isOpenCodeServerLost(error) ? sourceText("error.provider.opencodeLocalServiceBlocked") : null,
  emptyAnswerFailure: ({ reasoned }) =>
    sourceText(reasoned ? "error.provider.opencodeReasoningWithoutAnswer" : "error.provider.opencodeNoAnswer"),
  textToolCallFailure: (answer) =>
    TEXT_TOOL_CALL_ENDING.test(answer) || isJsonToolCall(answer)
      ? sourceText("error.provider.opencodeToolCallsAsText")
      : null,
  answerToolCall: { mayStart: mayStartJsonToolCall, whole: isJsonToolCall },
  stillStarting: isOpenCodeStarting,
  retryableSessionSetupFailure: (error, detail) => {
    if (OPENCODE_CREDENTIALS_REJECTED.test(detail)) return null;
    if (isOpenCodeStorageFailure(error, /\bdatabase is locked\b/u))
      return sourceText("error.provider.opencodeStorageFailure");
    if (!isOpenCodeInternalFailure(error)) return null;
    const cause = openCodeFailureCause(error, null);
    return cause === null || cause === "provider_unavailable"
      ? sourceText("error.provider.opencodeServiceFailure")
      : null;
  },
  restoreFailure: (error, method) => {
    if (method === "resume" && isOpenCodeStarting(error)) return "wait-for-start";
    return isOpenCodeServiceFailure(error) ? "list-sessions" : null;
  },
  keepModelsOnRefreshFailure: true,
  partialModelsAtStart: true,
  loadingRefusalMs: OPENCODE_LOADING_REFUSAL_MS,
  modelNotOffered: (error) => error.code === -32602 && isRecord(error.data) && typeof error.data.modelId === "string",
  streamAnswerBeforePromptReturns: true,
  thoughtsInsideAnswer: true,
  thoughtPartIds: /:reasoning:\d+$/u,
  leadingTaggedThoughts: true,
  unsentBackgroundTurns: true,
  backgroundJobTurns: true,
  backgroundTurnsSentSince: { tasks: "2.4.0", jobs: "2.6.7" },
  contextCompaction: "events",
  reopenKeepsPrompts: true,
  keepsFailedPrompts: true,
  modelRetryUpdate: isOpenCodeTimeoutRetry,
  modelStallFactor: openCodeHeaderWaitFactor,
  retryUpdate: openCodeRetryUpdate,
  attemptRetry: isOpenCodeAttemptRetry,
  finishedCompaction: openCodeFinishedCompaction,
  messagePerId: true,
  mcpServersPerDirectory: true,
  mcpConnectLimitMs: 30_000,
  openToolStallMs: 30 * 60_000,
  runsCommand: runsOpenCodeCommand,
  relayStdioMcpServers: true,
  toolLoopRefusal: { refused: isToolLoopRefusal, sentBefore: "2.0.0" },
  computerUseSessionProcesses: true,
  childSessionUpdates: true,
  promptMediaBase64Bytes: OPENCODE_PROMPT_MEDIA_BASE64_BYTES,
};
