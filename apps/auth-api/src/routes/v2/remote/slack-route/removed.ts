import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const slackId = z.string().regex(/^[A-Z0-9]{1,32}$/u);
const removedSchema = z.object({ appId: slackId, teamId: slackId, removedAt: z.number().int().positive() });

export const Route = createFileRoute("/v2/remote/slack-route/removed")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, removedSchema, {
              code: "invalid_slack_route",
              message: "The Slack route is invalid.",
            });
            if (body instanceof Response) return body;
            yield* requestRemoteControlPlane().removeSlackWorkspace(body);
            return new Response(null, { status: 204 });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
