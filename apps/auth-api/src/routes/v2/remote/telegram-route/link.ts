import {
  TELEGRAM_BOT_ID_PATTERN,
  TELEGRAM_CHAT_ID_PATTERN,
  TELEGRAM_LINK_CODE_PATTERN,
} from "@openbot/contracts/signal-protocol/telegram-route";
import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { z } from "zod";
import { runApiResponse } from "../../../../server/effect-runtime";
import { json, remoteControlPlaneErrorResponse, requestRemoteControlPlane } from "../../../../server/request-auth";
import { readSignedRemoteBody } from "../../../../server/signed-remote-body";

const telegramLinkSchema = z.object({
  botId: z.string().regex(TELEGRAM_BOT_ID_PATTERN),
  chatId: z.string().regex(TELEGRAM_CHAT_ID_PATTERN),
  code: z.string().regex(TELEGRAM_LINK_CODE_PATTERN),
});

export const Route = createFileRoute("/v2/remote/telegram-route/link")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readSignedRemoteBody(request, telegramLinkSchema, {
              code: "invalid_telegram_link",
              message: "The Telegram link is invalid.",
            });
            if (body instanceof Response) return body;
            return json(yield* requestRemoteControlPlane().linkTelegramChat(body));
          }),
          remoteControlPlaneErrorResponse,
        ),
    },
  },
});
