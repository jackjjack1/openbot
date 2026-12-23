import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../server/effect-runtime";
import { REMOTE_AUTH_EVENT_PAGE_LIMIT } from "../../../server/remote-control-plane";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../server/request-auth";
import { readSignedRemoteBody } from "../../../server/signed-remote-body";

const authEventPageSchema = z.object({
  after: z.object({
    attemptedAt: z.number().int().nonnegative(),
    eventId: z.string().max(64),
  }),
  limit: z.number().int().min(1).max(REMOTE_AUTH_EVENT_PAGE_LIMIT),
});

export const Route = createFileRoute("/v2/remote/auth-events")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, authEventPageSchema, {
              code: "invalid_auth_event_cursor",
              message: "The auth event cursor is invalid.",
            });
            if (body instanceof Response) return body;
            return json(yield* requestRemoteControlPlane().authEventsAfter(body.after, body.limit));
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
