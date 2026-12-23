import { Effect } from "effect";
import type {
  IngressAnswer,
  IngressDelivery,
  MessagingIngress,
  MessagingTransport,
  TransportSink,
} from "../messaging-types";
import { RelayLink } from "../relay-link";
import { discordInboundAction, discordInboundMessage } from "./discord-events";

const OK: IngressAnswer = { status: 200 };

export class DiscordTransport implements MessagingTransport {
  readonly #link: RelayLink;

  constructor(ingress: MessagingIngress, guildId: string) {
    this.#link = new RelayLink({
      platform: "discord",
      ingress,
      onRoutes: (changed) => ingress.onDiscordRoutes((guildIds) => changed(guildIds.has(guildId))),
    });
  }

  start(sink: TransportSink): void {
    this.#link.start(sink);
  }

  reconnect(): void {}

  stop(): Effect.Effect<void> {
    return this.#link.stop();
  }

  readonly deliver = Effect.fn("DiscordTransport.deliver")((delivery: IngressDelivery) =>
    Effect.sync((): IngressAnswer => {
      const sink = this.#link.sink;
      if (!sink) return { status: 503 };
      if (delivery.platform !== "discord") return { status: 400 };
      const event = delivery.delivery;
      if (event.kind === "removed") {
        sink.state("invalid_token");
        return OK;
      }
      if (event.kind === "interaction") {
        if (this.#link.remember(`interaction:${event.interaction.id}`)) return OK;
        const action = discordInboundAction(event.interaction);
        if (action) sink.action(action);
        return OK;
      }
      if (this.#link.remember(`message:${event.message.id}`)) return OK;
      sink.message(discordInboundMessage(event.message));
      return OK;
    }),
  );
}
