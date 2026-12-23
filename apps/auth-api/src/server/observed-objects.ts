import type { AccountAnalyticsEvent } from "./account-analytics";
import type { AccountLive } from "./account-live-object";
import type { HostState } from "./host-state-object";
import { type ObjectFailure, objectFailure } from "./object-failure";
import { currentRequestColo } from "./request-continent";

export const OBSERVED_OBJECTS = ["AccountLive", "HostState"] as const;
export type ObservedObject = (typeof OBSERVED_OBJECTS)[number];

interface ObjectCallFailures {
  readonly object: ObservedObject;
  readonly method: string;
  readonly kind: ObjectFailure;
  readonly colo: string;
  readonly message: string;
  count: number;
  readonly firstMinute: string;
  lastMinute: string;
}

export const OBJECT_FAILURE_REPORT_INTERVAL_MS = 60_000;
export const MAX_OBJECT_FAILURE_MESSAGE = 160;
export const OBJECT_FAILURE_METHOD_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u;
export const OBJECT_FAILURE_COLO_PATTERN = /^(?:[A-Z]{3}|unknown)$/u;
export const OBJECT_FAILURE_MINUTE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/u;
const MAX_GROUPS = 40;

const pending = new Map<string, ObjectCallFailures>();
let lastReportAt = 0;

export function objectFailureMessage(text: string): string {
  return text
    .replace(/https?:\/\/\S+/giu, "<url>")
    .replace(/\S+@\S+/gu, "<email>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, "<id>")
    .replace(/\b[0-9a-f]{8,}\b/giu, "<hex>")
    .replace(/[A-Za-z0-9_-]{24,}/gu, "<token>")
    .replace(/\d{4,}/gu, "<n>")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, MAX_OBJECT_FAILURE_MESSAGE);
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

function minuteOf(now: number): string {
  return `${new Date(now).toISOString().slice(0, 16)}Z`;
}

function noteObjectCallFailure(object: ObservedObject, method: string, error: unknown, now = Date.now()) {
  const kind = objectFailure(error);
  const requestColo = currentRequestColo();
  const colo = requestColo && OBJECT_FAILURE_COLO_PATTERN.test(requestColo) ? requestColo : "unknown";
  const message = objectFailureMessage(errorText(error));
  const name = OBJECT_FAILURE_METHOD_PATTERN.test(method) ? method : "other";
  const minute = minuteOf(now);
  const key = `${object}|${name}|${kind}|${colo}|${message}`;
  const known = pending.get(key);
  if (known) {
    known.count += 1;
    known.lastMinute = minute;
    return;
  }
  if (pending.size >= MAX_GROUPS) {
    const overflowKey = `${object}|overflow`;
    const overflow = pending.get(overflowKey);
    if (overflow) {
      overflow.count += 1;
      overflow.lastMinute = minute;
    } else {
      pending.set(overflowKey, {
        object,
        method: "overflow",
        kind: "other",
        colo: "unknown",
        message: "",
        count: 1,
        firstMinute: minute,
        lastMinute: minute,
      });
    }
    return;
  }
  pending.set(key, { object, method: name, kind, colo, message, count: 1, firstMinute: minute, lastMinute: minute });
}

export function takeObjectCallFailures(now = Date.now()): AccountAnalyticsEvent[] {
  if (pending.size === 0 || now - lastReportAt < OBJECT_FAILURE_REPORT_INTERVAL_MS) return [];
  lastReportAt = now;
  const events = [...pending.values()].map(
    (group): AccountAnalyticsEvent => ({
      name: "object_call_failed",
      object: group.object,
      method: group.method,
      kind: group.kind,
      colo: group.colo,
      message: group.message,
      count: group.count,
      firstMinute: group.firstMinute,
      lastMinute: group.lastMinute,
    }),
  );
  pending.clear();
  return events;
}

function observedCall<R>(object: ObservedObject, method: string, call: () => R): R {
  let result: R;
  try {
    result = call();
  } catch (error) {
    noteObjectCallFailure(object, method, error);
    throw error;
  }
  Promise.resolve(result).then(undefined, (error: unknown) => noteObjectCallFailure(object, method, error));
  return result;
}

type StubMethod = (...args: never[]) => PromiseLike<void> | void;
type StubMember = StubMethod | DurableObjectId | string | undefined;

function hasStubMembers<S extends object>(value: S): value is S & Record<PropertyKey, StubMember> {
  return typeof value === "object" && value !== null;
}

function observedStub<S extends object>(stub: S, object: ObservedObject): S {
  return new Proxy(stub, {
    get(target, property) {
      if (!hasStubMembers(target)) return undefined;
      const value = target[property];
      if (typeof value !== "function" || typeof property !== "string" || property === "then") return value;
      return (...args: never[]) =>
        observedCall(object, property, () => Function.prototype.apply.call(value, target, args));
    },
  });
}

function observedFactory<S extends object>(object: ObservedObject, method: string, create: () => S): S {
  try {
    return observedStub(create(), object);
  } catch (error) {
    noteObjectCallFailure(object, method, error);
    throw error;
  }
}

function observedNamespace<T extends Rpc.DurableObjectBranded | undefined>(
  namespace: DurableObjectNamespace<T>,
  object: ObservedObject,
): DurableObjectNamespace<T> {
  return {
    newUniqueId: (options) => namespace.newUniqueId(options),
    idFromName: (name) => namespace.idFromName(name),
    idFromString: (id) => namespace.idFromString(id),
    get: (id, options) => observedFactory(object, "get", () => namespace.get(id, options)),
    getByName: (name, options) => observedFactory(object, "getByName", () => namespace.getByName(name, options)),
    jurisdiction: (jurisdiction) => observedNamespace(namespace.jurisdiction(jurisdiction), object),
  };
}

interface ObjectBindings {
  readonly ACCOUNT_LIVE?: DurableObjectNamespace<AccountLive> | undefined;
  readonly HOST_STATE?: DurableObjectNamespace<HostState> | undefined;
}

export function observedObjectBindings<B extends ObjectBindings>(bindings: B): B {
  return {
    ...bindings,
    ...(bindings.ACCOUNT_LIVE ? { ACCOUNT_LIVE: observedNamespace(bindings.ACCOUNT_LIVE, "AccountLive") } : {}),
    ...(bindings.HOST_STATE ? { HOST_STATE: observedNamespace(bindings.HOST_STATE, "HostState") } : {}),
  };
}
