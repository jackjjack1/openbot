import { sourceText } from "@openbot/i18n/source";
import { Context, Effect, Schema } from "effect";

export class BrowserOperationError extends Schema.TaggedError<BrowserOperationError>()("BrowserOperationError", {
  cause: Schema.Defect(),
}) {}

export const BrowserInputHold = Context.Reference<() => Error | null>("openbot/BrowserInputHold", {
  defaultValue: () => () => null,
});

export function browserFailure(cause: unknown): BrowserOperationError {
  return cause instanceof BrowserOperationError ? cause : new BrowserOperationError({ cause });
}

export class BrowserPageLoadFailure extends Error {}

export function pageLoadFailure(failure: BrowserOperationError): BrowserOperationError {
  const { cause } = failure;
  if (cause instanceof BrowserPageLoadFailure) return failure;
  return new BrowserOperationError({
    cause: new BrowserPageLoadFailure(cause instanceof Error ? cause.message : String(cause), { cause }),
  });
}

export const browserCall = <A>(operation: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: operation, catch: browserFailure });
export const browserSync = <A>(operation: () => A) => Effect.try({ try: operation, catch: browserFailure });

interface SecureInputFailure {
  readonly match: string;
  readonly reason: string;
  readonly retryStep?: string;
}

const fixedFailure = (reason: string): SecureInputFailure => ({ match: reason, reason });

const SECURE_INPUT_FAILURES: readonly SecureInputFailure[] = [
  fixedFailure("Authentication page changed."),
  fixedFailure("Authentication target changed."),
  fixedFailure("Authentication submit button is not ready."),
  fixedFailure("Authentication field did not keep the value."),
  fixedFailure("Authentication submission timed out."),
  fixedFailure("Authentication page reload timed out."),
  fixedFailure(sourceText("error.backend.authExpired")),
  {
    match: "Target is covered by ",
    reason: "Target is covered by another element.",
    retryStep: "Dismiss the covering layer, or choose a visible submit target.",
  },
  {
    match: "Element has no visible clickable ",
    reason: "Element has no visible clickable area.",
    retryStep: "Choose a visible submit target.",
  },
  {
    match: "a connected popup or opener tab shows the same site",
    reason: "Secure input is unavailable while a connected popup or opener tab shows the same site.",
    retryStep: "Close that tab, then call submit_secret again.",
  },
];

export const SECURE_INPUT_ADDRESS_BLOCKED =
  "The page tried to send the secret in its address, so OpenBot stopped the sign-in.";
export const SECURE_INPUT_CAUSE_UNKNOWN = "OpenBot did not recognize the cause.";

export function secureInputFailure(error: BrowserOperationError): SecureInputFailure | undefined {
  const message = error.cause instanceof Error ? error.cause.message : "";
  return SECURE_INPUT_FAILURES.find(({ match }) => message.includes(match));
}
