import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { runApiResponse } from "../../../server/effect-runtime";
import { apiError, githubInstallationTokensErrorResponse, json, requestUser } from "../../../server/request-auth";

export const Route = createFileRoute("/v1/feedback/similar")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const user = yield* requestUser(request);
            if (!user) return apiError(401, "unauthorized", "Sign in is required.");
            return json({ issues: [] });
          }),
          githubInstallationTokensErrorResponse,
        ),
    },
  },
});
