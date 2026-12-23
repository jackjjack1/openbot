import { AsyncLocalStorage } from "node:async_hooks";

interface RequestPlace {
  readonly continent: string | null;
  readonly colo: string | null;
}

const requestPlaces = new AsyncLocalStorage<RequestPlace>();

function cfText(request: Request, key: "continent" | "colo"): string | null {
  const cf = "cf" in request ? request.cf : undefined;
  if (typeof cf !== "object" || cf === null || !(key in cf)) return null;
  const value = cf[key];
  return typeof value === "string" ? value : null;
}

export function withRequestContinent<A>(request: Request, handle: () => Promise<A>): Promise<A> {
  return requestPlaces.run({ continent: cfText(request, "continent"), colo: cfText(request, "colo") }, handle);
}

export function currentRequestContinent(): string | null {
  return requestPlaces.getStore()?.continent ?? null;
}

export function currentRequestColo(): string | null {
  return requestPlaces.getStore()?.colo ?? null;
}
