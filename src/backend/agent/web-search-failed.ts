import { Schema } from "effect";

const WebSearchFailureReason = Schema.Literals(["not-connected", "usage-limit", "busy", "unfinished"]);

export type WebSearchFailureReason = typeof WebSearchFailureReason.Type;

export class WebSearchFailed extends Schema.TaggedError<WebSearchFailed>()("WebSearchFailed", {
  reason: WebSearchFailureReason,
  cause: Schema.Defect(),
}) {}
