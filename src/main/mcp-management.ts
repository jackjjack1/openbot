import type { McpManagementInput } from "@openbot/contracts/openbot-mcp";
import { isFixedSourceText, sourceText } from "@openbot/i18n/source";
import { Effect, Result } from "effect";
import { McpOperationError } from "../backend/mcp-effects";
import type { TeamApiOpenBotMcp } from "./team-api/dependencies";

export async function manageOpenBotMcp(server: TeamApiOpenBotMcp, input: McpManagementInput, includeLinkIssues = true) {
  const result = await Effect.runPromise(Effect.result(server.manage(input, includeLinkIssues)));
  if (Result.isSuccess(result)) return result.success;
  const error = result.failure instanceof McpOperationError ? result.failure.cause : result.failure;
  throw new Error(
    error instanceof Error && isFixedSourceText(error.message)
      ? error.message
      : sourceText("error.mcp.managementFailed"),
  );
}
