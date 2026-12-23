import {
  bugReportPlatform,
  FEEDBACK_QUESTIONS,
  type FeedbackFacts,
  type FeedbackFollowUp,
  type FeedbackHost,
  parseFeedbackStatus,
} from "@openbot/contracts/feedback";
import { decodeRecord, requiredNumber, requiredString } from "@openbot/contracts/ipc-decoding";
import { isDynamicRecord, isOneOf } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { app } from "electron";
import { version as developmentVersion } from "../../package.json";
import type { AgentFeedback, FeedbackSendResult, FeedbackWithdrawResult } from "../backend/agent/openbot-tool-router";
import { type ToolOperationFailed, toToolOperationFailed } from "../backend/agent/tool-operation";
import type { CentralAuthOperationError } from "./central-auth-effects";
import { authApiErrorCode, authApiRateLimit } from "./central-auth-manager";

export function feedbackFacts(host?: FeedbackHost): FeedbackFacts {
  const platform = bugReportPlatform(process.platform);
  return {
    platform,
    version: app.isPackaged ? app.getVersion() : developmentVersion,
    os: `${platform} ${process.getSystemVersion()} (${process.arch})`,
    builtFromSource: !app.isPackaged,
    ...(host ? { host } : {}),
  };
}

function feedbackFollowUp(value: unknown): FeedbackFollowUp | null {
  if (
    !isDynamicRecord(value) ||
    !isOneOf(FEEDBACK_QUESTIONS, value.question) ||
    typeof value.id !== "number" ||
    !Number.isSafeInteger(value.id) ||
    value.id < 1
  )
    return null;
  return { id: value.id, question: value.question };
}

interface FeedbackAuth {
  signedIn(): boolean;
  requestAuthorized<T>(
    path: string,
    init: RequestInit,
    decoder: (value: unknown) => T,
  ): Effect.Effect<T, CentralAuthOperationError>;
}

export function feedbackSender(auth: FeedbackAuth): AgentFeedback {
  return {
    signedIn: () => auth.signedIn(),
    followUp: (number) =>
      auth
        .requestAuthorized(
          "/v1/feedback/follow-up",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ number }),
          },
          (value) => {
            const { followUp, status } = decodeRecord(value, "Feedback follow-up");
            return { followUp: feedbackFollowUp(followUp), status: parseFeedbackStatus(status) };
          },
        )
        .pipe(Effect.catch(() => Effect.succeed("unavailable" as const))),
    send: (feedback) =>
      Effect.suspend((): Effect.Effect<FeedbackSendResult, ToolOperationFailed> => {
        if (!auth.signedIn()) return Effect.succeed({ status: "signedOut" } as const);
        return auth
          .requestAuthorized(
            "/v1/feedback",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...feedback, commentOnly: feedback.sameAs !== null }),
            },
            (value) => {
              const issue = decodeRecord(value, "Feedback");
              return {
                status: "sent",
                url: requiredString(issue, "url"),
                number: requiredNumber(issue, "number"),
                comment: issue.comment === true,
              } as const;
            },
          )
          .pipe(
            Effect.catch((error): Effect.Effect<FeedbackSendResult, CentralAuthOperationError> => {
              if (authApiErrorCode(error.cause) === "issue_not_open")
                return Effect.succeed({ status: "closed" } as const);
              const limit = authApiRateLimit(error.cause);
              if (!limit) return Effect.fail(error);
              return Effect.succeed({
                status: "limited",
                daily: limit.code === "feedback_daily_limit",
                retryAfterSeconds: limit.retryAfterSeconds,
              } as const);
            }),
            toToolOperationFailed,
          );
      }),
    withdraw: (number) =>
      Effect.suspend((): Effect.Effect<FeedbackWithdrawResult, ToolOperationFailed> => {
        if (!auth.signedIn()) return Effect.succeed({ status: "signedOut" } as const);
        return auth
          .requestAuthorized(
            "/v1/feedback/withdraw",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ number }),
            },
            (value) => {
              decodeRecord(value, "Withdrawn feedback");
              return { status: "withdrawn" } as const;
            },
          )
          .pipe(
            Effect.catch((error): Effect.Effect<FeedbackWithdrawResult, CentralAuthOperationError> => {
              const code = authApiErrorCode(error.cause);
              if (code === "feedback_not_yours") return Effect.succeed({ status: "notYours" } as const);
              if (
                code === "feedback_withdraw_unavailable" ||
                code === "github_app_unavailable" ||
                code === "feedback_unavailable"
              )
                return Effect.succeed({ status: "unavailable" } as const);
              if (code === "feedback_moved") return Effect.succeed({ status: "moved" } as const);
              const limit = authApiRateLimit(error.cause);
              if (limit)
                return Effect.succeed({ status: "limited", retryAfterSeconds: limit.retryAfterSeconds } as const);
              return Effect.fail(error);
            }),
            toToolOperationFailed,
          );
      }),
  };
}
