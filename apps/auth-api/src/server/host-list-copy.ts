import {
  ACCOUNT_BOOKMARK_HEADER,
  ACCOUNT_HOST_BOOKMARK_HEADER,
  isAccountBookmark,
  newerAccountBookmark,
} from "@openbot/contracts/account-bookmark";
import { Effect, Schema } from "effect";
import { type AccountLiveBindings, accountLiveNamespace, hostListCopyOn } from "./account-live";
import type { AccountLive } from "./account-live-object";
import type { HostListClientBookmarks } from "./host-list-reads";
import { d1OverloadedRecently, rememberD1Overload } from "./observed-d1";
import { type RemoteControlPlane, RemoteControlPlaneError } from "./remote-control-plane";
import type { AuthUser } from "./types";

const HOST_LIST_COPY_MAX_AGE_MS = 120_000;

type HostList = Effect.Success<ReturnType<RemoteControlPlane["listHostsWithTransfers"]>>;

export type HostListCopyReply =
  | { readonly kind: "list"; readonly text: string; readonly hostBookmark?: string | null }
  | {
      readonly kind: "refused";
      readonly status: number;
      readonly code: string;
      readonly message: string;
      readonly overloaded: boolean;
    }
  | { readonly kind: "failed"; readonly overloaded: boolean };

export class HostListCopyFailed extends Schema.TaggedError<HostListCopyFailed>()("HostListCopyFailed", {}) {}

export function hostListCopyNamespace(bindings: AccountLiveBindings): DurableObjectNamespace<AccountLive> | null {
  return hostListCopyOn(bindings) ? accountLiveNamespace(bindings) : null;
}

function headerBookmark(request: Request, header: string): string | null {
  const value = request.headers.get(header);
  return isAccountBookmark(value) ? value : null;
}

export function requestBookmarks(request: Request): HostListClientBookmarks {
  return {
    main: headerBookmark(request, ACCOUNT_BOOKMARK_HEADER),
    host: headerBookmark(request, ACCOUNT_HOST_BOOKMARK_HEADER),
  };
}

export interface CopiedHostList {
  readonly text: string;
  readonly hostBookmark: string | null;
}

export function copiedListResponse({ text, hostBookmark }: CopiedHostList): Response {
  return new Response(text, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...(hostBookmark === null ? {} : { [ACCOUNT_HOST_BOOKMARK_HEADER]: hostBookmark }),
    },
  });
}

interface KeptHostList {
  readonly userId: string;
  readonly email: string;
  readonly text: string;
  readonly bookmark: string | null;
  readonly hostBookmark: string | null;
  readonly readAt: number;
}

interface HostListRead {
  readonly userId: string;
  readonly email: string;
  readonly client: HostListClientBookmarks;
  readonly reply: Promise<HostListCopyReply>;
}

function sameAccount(kept: { readonly userId: string; readonly email: string }, user: AuthUser): boolean {
  return kept.userId === user.id && kept.email === user.email;
}

function covers(kept: string | null, wanted: string | null): boolean {
  return wanted === null || newerAccountBookmark(kept, wanted) === kept;
}

export interface HostListSource {
  read(
    user: AuthUser,
    client: HostListClientBookmarks,
  ): Promise<{ readonly body: HostList; readonly bookmark: string | null; readonly hostBookmark: string | null }>;
}

export class HostListCopy {
  #kept: KeptHostList | null = null;
  #reading: HostListRead | null = null;
  #generation = 0;

  constructor(readonly source: HostListSource) {}

  clear(): void {
    this.#kept = null;
    this.#reading = null;
    this.#generation += 1;
  }

  list(user: AuthUser, client: HostListClientBookmarks, now: number): Promise<HostListCopyReply> {
    const kept = this.#kept;
    if (
      kept &&
      sameAccount(kept, user) &&
      now - kept.readAt < HOST_LIST_COPY_MAX_AGE_MS &&
      covers(kept.bookmark, client.main) &&
      covers(kept.hostBookmark, client.host)
    )
      return Promise.resolve({ kind: "list", text: kept.text, hostBookmark: kept.hostBookmark });
    const reading = this.#reading;
    if (
      reading &&
      sameAccount(reading, user) &&
      covers(reading.client.main, client.main) &&
      covers(reading.client.host, client.host)
    )
      return reading.reply;
    this.#generation += 1;
    const generation = this.#generation;
    const reply: Promise<HostListCopyReply> = this.#read(generation, user, client, now).finally(() => {
      if (this.#reading?.reply === reply) this.#reading = null;
    });
    this.#reading = { userId: user.id, email: user.email, client, reply };
    return reply;
  }

  async #read(
    generation: number,
    user: AuthUser,
    client: HostListClientBookmarks,
    readAt: number,
  ): Promise<HostListCopyReply> {
    try {
      const listed = await this.source.read(user, client);
      const text = JSON.stringify(listed.body);
      if (generation === this.#generation)
        this.#kept = {
          userId: user.id,
          email: user.email,
          text,
          bookmark: newerAccountBookmark(client.main, listed.bookmark),
          hostBookmark: newerAccountBookmark(client.host, listed.hostBookmark),
          readAt,
        };
      return { kind: "list", text, hostBookmark: listed.hostBookmark };
    } catch (error) {
      const overloaded = d1OverloadedRecently(Date.now());
      if (error instanceof RemoteControlPlaneError)
        return { kind: "refused", status: error.status, code: error.code, message: error.message, overloaded };
      console.error("Host list copy read failed.");
      return { kind: "failed", overloaded };
    }
  }
}

async function askHostListCopy(
  namespace: DurableObjectNamespace<AccountLive>,
  user: AuthUser,
  client: HostListClientBookmarks,
): Promise<HostListCopyReply> {
  return await namespace.get(namespace.idFromName(user.id)).hostList(user, client.main, client.host);
}

export const copiedHostList = Effect.fn("HostListCopy.list")(function* (
  namespace: DurableObjectNamespace<AccountLive>,
  user: AuthUser,
  client: HostListClientBookmarks,
): Effect.fn.Return<CopiedHostList | null, RemoteControlPlaneError | HostListCopyFailed> {
  const reply = yield* Effect.tryPromise(() => askHostListCopy(namespace, user, client)).pipe(
    Effect.catch(() => Effect.succeed(null)),
  );
  if (reply === null) return null;
  if (reply.kind === "list") return { text: reply.text, hostBookmark: reply.hostBookmark ?? null };
  if (reply.overloaded) rememberD1Overload();
  if (reply.kind === "refused") return yield* new RemoteControlPlaneError(reply.status, reply.code, reply.message);
  return yield* new HostListCopyFailed();
});
