import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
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
import { slackInboundAction, slackInboundMessage } from "./slack-events";

const OK: IngressAnswer = { status: 200 };

export interface SlackEventsTransportOptions {
  identity: ConnectionIdentity;
  ingress: MessagingIngress;
}

export class SlackEventsTransport implements MessagingTransport {
  readonly #identity: ConnectionIdentity;
  readonly #link: RelayLink;

  constructor(options: SlackEventsTransportOptions) {
    this.#identity = options.identity;
    this.#link = new RelayLink({
      platform: "slack",
      ingress: options.ingress,
      onRoutes: (changed) =>
        options.ingress.onLinkedRoutes("slack", (ids) =>
          changed(ids === null || ids.has(options.identity.workspaceId)),
        ),
    });
  }

  start(sink: TransportSink): void {
    this.#link.start(sink);
  }

  reconnect(): void {}

  stop(): Effect.Effect<void> {
    return this.#link.stop();
  }

  readonly deliver = Effect.fn("SlackEvents.deliver")((delivery: IngressDelivery) =>
    Effect.sync((): IngressAnswer => {
      const sink = this.#link.sink;
      if (!sink) return { status: 503 };
      if (delivery.platform !== "slack") return { status: 400 };
      const text = new TextDecoder().decode(delivery.body);
      if (delivery.kind === "interactivity") {
        const payload = parseRecord(new URLSearchParams(text).get("payload") ?? "");
        if (!payload) return { status: 400 };
        if (payload.api_app_id !== undefined && payload.api_app_id !== this.#identity.appId) return { status: 404 };
        const action = slackInboundAction(payload, this.#identity.workspaceId);
        if (action) sink.action(action);
        return OK;
      }
      const body = parseRecord(text);
      if (!body) return { status: 400 };
      if (body.type !== "event_callback") return OK;
      if (body.api_app_id !== this.#identity.appId) return { status: 404 };
      if (isString(body.event_id) && this.#link.remember(body.event_id)) return OK;
      const event = body.event;
      if (isDynamicRecord(event) && (event.type === "app_uninstalled" || event.type === "tokens_revoked")) {
        sink.state("invalid_token");
        return OK;
      }
      if (isDynamicRecord(event) && event.type === "channel_created") {
        if (isDynamicRecord(event.channel) && isString(event.channel.id)) sink.placeCreated?.(event.channel.id);
        return OK;
      }
      const message = slackInboundMessage(
        body,
        this.#identity.workspaceId,
        this.#identity.botUserId,
        this.#identity.botId ?? "",
      );
      if (message) sink.message(message);
      return OK;
    }),
  );
}

function parseRecord(text: string): DynamicRecord | null {
  try {
    const value = JSON.parse(text);
    return isDynamicRecord(value) ? value : null;
  } catch {
    return null;
  }
}
