import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { runApiResponse } from "../../../../server/effect-runtime";
import { remoteResumeClaimsSchema } from "../../../../server/remote-resume-claims";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

export const Route = createFileRoute("/v2/remote/resume/validate")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, remoteResumeClaimsSchema, {
              code: "invalid_resume_claims",
              message: "The resume claims are invalid.",
            });
            if (body instanceof Response) return body;
            return json({ valid: yield* requestRemoteControlPlane().validateResumeClaims(body) });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
