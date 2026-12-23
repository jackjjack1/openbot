import { env } from "cloudflare:workers";
import { Effect } from "effect";
import { runApiResponse } from "./effect-runtime";
import { copiedHostList, copiedListResponse, hostListCopyNamespace, requestBookmarks } from "./host-list-copy";
import {
  apiError,
  json,
  remoteControlPlaneErrorResponse,
  requestRemoteControlPlane,
  requestUser,
} from "./request-auth";
import { requireWorkerBindings } from "./types";

export function hostListResponse(request: Request): Promise<Response> {
  return runApiResponse(
    Effect.gen(function* () {
      const user = yield* requestUser(request);
      if (!user) return apiError(401, "unauthorized", "Sign in is required.");
      const copy = hostListCopyNamespace(requireWorkerBindings(env));
      const copied = copy ? yield* copiedHostList(copy, user, requestBookmarks(request)) : null;
      if (copied !== null) return copiedListResponse(copied);
      return json(yield* requestRemoteControlPlane().listHostsWithTransfers(user));
    }),
    remoteControlPlaneErrorResponse,
  );
}
