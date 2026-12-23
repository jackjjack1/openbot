import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const removedSchema = z.object({ guildId: z.string().regex(/^[0-9]{1,24}$/u) });

export const Route = createFileRoute("/v2/remote/discord-route/removed")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, removedSchema, {
              code: "invalid_discord_route",
              message: "The Discord route is invalid.",
            });
            if (body instanceof Response) return body;
            yield* requestRemoteControlPlane().removeDiscordGuild(body.guildId);
            return new Response(null, { status: 204 });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
