import { DISCORD_ROUTE_GUILDS_LIMIT } from "@openbot/contracts/signal-protocol/discord-route";
import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const discordRouteSchema = z.object({
  hostId: z.string().min(1).max(256),
  guilds: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        linkedAt: z.number().int().nonnegative(),
      }),
    )
    .max(DISCORD_ROUTE_GUILDS_LIMIT),
});

export const Route = createFileRoute("/v2/remote/discord-route/validate")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, discordRouteSchema, {
              code: "invalid_discord_route",
              message: "The Discord route is invalid.",
            });
            if (body instanceof Response) return body;
            return json({ guilds: yield* requestRemoteControlPlane().validateDiscordRoute(body) });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
