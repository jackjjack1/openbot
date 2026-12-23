import { SLACK_ROUTE_TEAMS_LIMIT } from "@openbot/contracts/signal-protocol/slack-route";
import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const slackRouteSchema = z.object({
  hostId: z.string().min(1).max(256),
  teams: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        appId: z.string().min(1).max(128),
        linkedAt: z.number().int().nonnegative(),
      }),
    )
    .max(SLACK_ROUTE_TEAMS_LIMIT),
});

export const Route = createFileRoute("/v2/remote/slack-route/validate")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, slackRouteSchema, {
              code: "invalid_slack_route",
              message: "The Slack route is invalid.",
            });
            if (body instanceof Response) return body;
            return json({ teams: yield* requestRemoteControlPlane().validateSlackRoute(body) });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
