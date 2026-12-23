import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { REMOTE_SIGNAL_HOSTS_BATCH_LIMIT } from "../../../../server/remote-control-plane";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const SIGNAL_HOSTS_BODY_LIMIT = 64 * 1024;

const signalHostsSchema = z.object({
  signal: z.string().regex(/^[a-z0-9-]{1,32}$/),
  hostIds: z.array(z.string().min(1).max(256)).min(1).max(REMOTE_SIGNAL_HOSTS_BATCH_LIMIT),
});

export const Route = createFileRoute("/v2/remote/signal-hosts/homed-elsewhere")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(
              request,
              signalHostsSchema,
              { code: "invalid_signal_hosts", message: "The Signal host list is invalid." },
              SIGNAL_HOSTS_BODY_LIMIT,
            );
            if (body instanceof Response) return body;
            return json({
              hostIds: yield* requestRemoteControlPlane().signalHostsHomedElsewhere(body.signal, body.hostIds),
            });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
