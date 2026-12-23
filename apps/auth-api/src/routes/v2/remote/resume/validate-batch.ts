import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { REMOTE_RESUME_BATCH_LIMIT } from "../../../../server/remote-control-plane";
import { remoteResumeClaimsSchema } from "../../../../server/remote-resume-claims";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const RESUME_BATCH_BODY_LIMIT = 128 * 1024;

const resumeBatchSchema = z.object({
  claims: z.array(remoteResumeClaimsSchema).min(1).max(REMOTE_RESUME_BATCH_LIMIT),
});

export const Route = createFileRoute("/v2/remote/resume/validate-batch")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(
              request,
              resumeBatchSchema,
              { code: "invalid_resume_claims", message: "The resume claims are invalid." },
              RESUME_BATCH_BODY_LIMIT,
            );
            if (body instanceof Response) return body;
            return json({ valid: yield* requestRemoteControlPlane().validateResumeClaimsBatch(body.claims) });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
