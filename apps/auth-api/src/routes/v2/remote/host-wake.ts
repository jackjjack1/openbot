import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../server/effect-runtime";
import { hostedServerErrorResponse, json, requestHostedServerService, schedule } from "../../../server/request-auth";
import { readSignedRemoteBody } from "../../../server/signed-remote-body";

const hostWakeSchema = z.object({
  hostId: z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/u),
  wake: z.boolean(),
});

export const Route = createFileRoute("/v2/remote/host-wake")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, hostWakeSchema, {
              code: "invalid_host",
              message: "The host is invalid.",
            });
            if (body instanceof Response) return body;
            const { hostId, wake } = body;
            const hosting = requestHostedServerService();
            const state = yield* hosting.routeState(hostId);
            if (!wake || (state !== "sleeping" && state !== "starting")) return json({ hostId, state });
            schedule(hosting.startForRoute(hostId));
            return json({ hostId, state: "starting" });
          }),
          hostedServerErrorResponse,
        ),
    },
  },
});
