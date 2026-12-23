import { Effect } from "effect";
import type {
  ConnectionIdentity,
  IngressAnswer,
  IngressDelivery,
  MessagingIngress,
  MessagingTransport,
  TransportSink,
} from "../messaging-types";
import { RelayLink } from "../relay-link";
import type { TelegramChatState } from "./telegram-chats";
import { parseTelegramUpdate, telegramUpdateEvent } from "./telegram-updates";

const OK: IngressAnswer = { status: 200 };

export interface TelegramTransportOptions {
  identity: ConnectionIdentity;
  ingress: MessagingIngress;
  state: TelegramChatState;
  chatId: string;
}

export class TelegramTransport implements MessagingTransport {
  readonly #identity: ConnectionIdentity;
  readonly #ingress: MessagingIngress;
  readonly #state: TelegramChatState;
  readonly #chatId: string;
  readonly #link: RelayLink;

  constructor(options: TelegramTransportOptions) {
    this.#identity = options.identity;
    this.#ingress = options.ingress;
    this.#state = options.state;
    this.#chatId = options.chatId;
    this.#link = new RelayLink({
      platform: "telegram",
      ingress: options.ingress,
      onRoutes: (changed) =>
        options.ingress.onLinkedRoutes("telegram", (ids) => changed(ids === null || ids.has(options.chatId))),
      available: () => options.ingress.telegram.available(),
    });
  }

  start(sink: TransportSink): void {
    this.#link.start(sink);
  }

  reconnect(): void {}

  stop(): Effect.Effect<void> {
    return this.#link.stop();
  }

  readonly deliver = Effect.fn("TelegramTransport.deliver")(function* (
    this: TelegramTransport,
    delivery: IngressDelivery,
  ) {
    const sink = this.#link.sink;
    if (!sink || delivery.platform !== "telegram") return { status: 503 } satisfies IngressAnswer;
    const update = parseTelegramUpdate(delivery.body);
    if (!update) return { status: 400 } satisfies IngressAnswer;
    const updateId = update.update_id;
    if (typeof updateId === "number" && this.#link.remember(updateId)) return OK;
    const event = telegramUpdateEvent(update, this.#identity.botUserId, this.#chatId, this.#state);
    if (!event) return OK;
    if (event.type === "removed")
      sink.state("removed", event.migratedTo ? { migratedTo: event.migratedTo } : undefined);
    else if (event.type === "renamed") sink.renamed?.(event.title);
    else if (event.type === "message") sink.message(event.message);
    else {
      yield* this.#ingress.telegram
        .call(this.#identity.botUserId, "answerCallbackQuery", { callback_query_id: event.callbackQueryId })
        .pipe(Effect.catch(() => Effect.void));
      if (event.action) sink.action(event.action);
    }
    return OK;
  });
}
