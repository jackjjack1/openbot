import { newerAccountBookmark } from "@openbot/contracts/account-bookmark";
import { withD1ReplicaReads, withD1ReplicaReadsOn } from "./d1-request-session";

const CHANGE_STORE_MS = 60_000;
const CHANGE_FRESH_MS = 5 * 60_000 + CHANGE_STORE_MS;
const CHANGE_EXISTS = "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'host_list_change'";
const CHANGE_SCHEMA =
  "CREATE TABLE IF NOT EXISTS host_list_change (slot INTEGER PRIMARY KEY CHECK (slot = 1), at INTEGER NOT NULL)";
const CHANGE_AT = "SELECT at FROM host_list_change WHERE slot = 1";
const CHANGE_SET = `INSERT INTO host_list_change(slot, at) VALUES (1, ?)
ON CONFLICT(slot) DO UPDATE SET at = excluded.at`;

export interface HostListClientBookmarks {
  readonly main: D1SessionBookmark | null;
  readonly host: D1SessionBookmark | null;
}

export interface HostListChangeSql {
  exec(query: string, ...bindings: number[]): { toArray(): Record<string, SqlStorageValue>[] };
}

export interface HostListReadResult<T> {
  readonly value: T;
  readonly bookmark: D1SessionBookmark | null;
  readonly hostBookmark: D1SessionBookmark | null;
}

interface HostListStart {
  readonly bookmark: D1SessionBookmark | null;
  readonly unbookmarked: D1SessionConstraint;
  readonly settles: boolean;
  readonly noRecentWrites: boolean;
}

const PRIMARY: HostListStart = {
  bookmark: null,
  unbookmarked: "first-primary",
  settles: true,
  noRecentWrites: false,
};
const UNCHANGED_REPLICA: HostListStart = {
  bookmark: null,
  unbookmarked: "first-unconstrained",
  settles: false,
  noRecentWrites: true,
};

export class HostListReads {
  #bookmark: D1SessionBookmark | null = null;
  #state: "cold" | "changed" | "settled" = "cold";
  #changes = 0;
  #storedAt: number | null = null;

  constructor(
    readonly sql: HostListChangeSql,
    readonly now: () => number = Date.now,
  ) {}

  changed(): void {
    this.#changes += 1;
    this.#state = "changed";
    const now = this.now();
    if (this.#storedAt !== null && now - this.#storedAt < CHANGE_STORE_MS) return;
    if (this.#storedAt === null) this.sql.exec(CHANGE_SCHEMA);
    this.sql.exec(CHANGE_SET, now);
    this.#storedAt = now;
  }

  async read<T>(
    main: D1Database,
    mainBookmark: D1SessionBookmark | null,
    host: D1Database | undefined,
    client: HostListClientBookmarks | null,
    handle: () => Promise<T>,
  ): Promise<HostListReadResult<T>> {
    if (!host) return { ...(await withD1ReplicaReads(main, mainBookmark, handle)), hostBookmark: null };
    const changes = this.#changes;
    const start = this.#start(client);
    const { value, bookmarks, primaryReads } = await withD1ReplicaReadsOn(
      [
        { source: main, bookmark: mainBookmark, unbookmarked: "first-unconstrained" },
        {
          source: host,
          bookmark: start.bookmark,
          unbookmarked: start.unbookmarked,
          noRecentWrites: start.noRecentWrites,
        },
      ],
      handle,
    );
    const hostBookmark = bookmarks[1] ?? null;
    if ((start.settles || primaryReads[1]) && hostBookmark !== null) {
      this.#bookmark = newerAccountBookmark(this.#bookmark, hostBookmark);
      if (changes === this.#changes) this.#state = "settled";
    }
    return { value, bookmark: bookmarks[0] ?? null, hostBookmark };
  }

  #start(client: HostListClientBookmarks | null): HostListStart {
    if (this.#state === "changed") return PRIMARY;
    if (this.#state === "settled")
      return {
        bookmark: newerAccountBookmark(this.#bookmark, client?.host ?? null),
        unbookmarked: "first-unconstrained",
        settles: true,
        noRecentWrites: false,
      };
    if (client === null || this.#changedRecently()) return PRIMARY;
    if (client.host !== null)
      return { bookmark: client.host, unbookmarked: "first-unconstrained", settles: true, noRecentWrites: false };
    return client.main === null ? UNCHANGED_REPLICA : PRIMARY;
  }

  #changedRecently(): boolean {
    if (this.sql.exec(CHANGE_EXISTS).toArray().length === 0) return false;
    const at = this.sql.exec(CHANGE_AT).toArray()[0]?.at;
    return typeof at === "number" && this.now() - at < CHANGE_FRESH_MS;
  }
}
