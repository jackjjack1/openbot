import { WEBHOOK_ROUTES_LIMIT } from "@openbot/contracts/signal-protocol/webhook-route";
import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const webhookRouteSchema = z.object({
  hostId: z.string().min(1).max(256),
  routes: z
    .array(z.object({ id: z.string().min(1).max(128), linkedAt: z.number().int().nonnegative() }))
    .max(WEBHOOK_ROUTES_LIMIT),
});

export const Route = createFileRoute("/v2/remote/webhook-route/validate")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, webhookRouteSchema, {
              code: "invalid_webhook_route",
              message: "The webhook route is invalid.",
            });
            if (body instanceof Response) return body;
            return json({ routes: yield* requestRemoteControlPlane().validateWebhookRoute(body) });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
