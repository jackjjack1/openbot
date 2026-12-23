import { Effect } from "effect";
import type { z } from "zod";
import { JSON_BODY_LIMIT, readRequestBytes } from "./json-body";
import { apiError, verifyRemoteServiceRequest } from "./request-auth";

export const readSignedRemoteBody = Effect.fn("RemoteService.readSignedRemoteBody")(function* <Body>(
  request: Request,
  schema: z.ZodType<Body>,
  invalid: { readonly code: string; readonly message: string },
  limit: number = JSON_BODY_LIMIT,
) {
  const text = new TextDecoder().decode(yield* readRequestBytes(request, limit));
  if (!(yield* verifyRemoteServiceRequest(request, text))) {
    return apiError(401, "invalid_signature", "The Remote service signature is invalid.");
  }
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
  } catch {
    return apiError(400, invalid.code, invalid.message);
  }
  return apiError(400, invalid.code, invalid.message);
});
