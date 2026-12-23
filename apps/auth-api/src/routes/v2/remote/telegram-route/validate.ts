import {
  TELEGRAM_BOT_ID_PATTERN,
  TELEGRAM_CHAT_ID_PATTERN,
  TELEGRAM_ROUTE_CHATS_LIMIT,
} from "@openbot/contracts/signal-protocol/telegram-route";
import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const telegramRouteSchema = z.object({
  hostId: z.string().min(1).max(256),
  chats: z
    .array(
      z.object({
        id: z.string().regex(TELEGRAM_CHAT_ID_PATTERN),
        botId: z.string().regex(TELEGRAM_BOT_ID_PATTERN),
        linkedAt: z.number().int().nonnegative(),
      }),
    )
    .max(TELEGRAM_ROUTE_CHATS_LIMIT),
});

export const Route = createFileRoute("/v2/remote/telegram-route/validate")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, telegramRouteSchema, {
              code: "invalid_telegram_route",
              message: "The Telegram route is invalid.",
            });
            if (body instanceof Response) return body;
            return json({ chats: yield* requestRemoteControlPlane().validateTelegramRoute(body) });
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
