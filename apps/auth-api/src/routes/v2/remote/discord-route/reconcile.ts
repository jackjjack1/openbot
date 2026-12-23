import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const RECONCILE_BODY_LIMIT = 1024 * 1024;
const RECONCILE_GUILDS_LIMIT = 40_000;

const reconcileSchema = z.object({
  guilds: z.array(z.string().regex(/^[0-9]{1,24}$/u)).max(RECONCILE_GUILDS_LIMIT),
  before: z.number().int().nonnegative(),
});

export const Route = createFileRoute("/v2/remote/discord-route/reconcile")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(
              request,
              reconcileSchema,
              { code: "invalid_discord_route", message: "The Discord route is invalid." },
              RECONCILE_BODY_LIMIT,
            );
            if (body instanceof Response) return body;
            return json({ removed: yield* requestRemoteControlPlane().reconcileDiscordGuilds(body) });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
