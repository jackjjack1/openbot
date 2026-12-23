import { isDynamicRecord, isOneOf } from "./runtime-values";

export const RETENTION_KINDS = ["threads", "memories", "main", "channels", "runs"] as const;
export type RetentionKind = (typeof RETENTION_KINDS)[number];

export const ARCHIVED_RETENTION_KINDS = ["threads", "memories"] as const satisfies readonly RetentionKind[];
export const MAX_RETENTION_DAYS = 3650;

export interface RetentionPolicy {
  enabled: boolean;
  kinds: RetentionKind[];
  archiveDays: number;
  deleteDays: number;
  files: boolean;
}

export const DEFAULT_RETENTION_POLICY: Readonly<RetentionPolicy> = {
  enabled: false,
  kinds: ["threads"],
  archiveDays: 14,
  deleteDays: 30,
  files: false,
};

export type RetentionCounts = Record<RetentionKind, number>;

export interface RetentionPreview {
  archive: RetentionCounts;
  delete: RetentionCounts;
  files: number;
  fileBytes: number;
}

export function emptyRetentionCounts(): RetentionCounts {
  return { threads: 0, memories: 0, main: 0, channels: 0, runs: 0 };
}

export function retentionArchives(policy: Pick<RetentionPolicy, "kinds">): boolean {
  return ARCHIVED_RETENTION_KINDS.some((kind) => policy.kinds.includes(kind));
}

export function retentionHasFiles(policy: Pick<RetentionPolicy, "kinds">): boolean {
  return policy.kinds.some((kind) => kind !== "memories");
}

export function isRetentionDays(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= MAX_RETENTION_DAYS;
}

export function parseRetentionPolicy(value: unknown): RetentionPolicy | null {
  if (
    !isDynamicRecord(value) ||
    typeof value.enabled !== "boolean" ||
    typeof value.files !== "boolean" ||
    !isRetentionDays(value.archiveDays) ||
    !isRetentionDays(value.deleteDays) ||
    !Array.isArray(value.kinds) ||
    !value.kinds.every((kind) => isOneOf(RETENTION_KINDS, kind))
  )
    return null;
  const chosen = new Set<unknown>(value.kinds);
  const policy: RetentionPolicy = {
    enabled: value.enabled,
    kinds: RETENTION_KINDS.filter((kind) => chosen.has(kind)),
    archiveDays: value.archiveDays,
    deleteDays: value.deleteDays,
    files: value.files,
  };
  if (policy.enabled && policy.kinds.length === 0) return null;
  if (retentionArchives(policy) && policy.deleteDays <= policy.archiveDays) return null;
  if (policy.files && !(policy.enabled && retentionHasFiles(policy))) return null;
  return policy;
}

export function decodeRetentionPolicy(value: unknown): RetentionPolicy {
  const policy = parseRetentionPolicy(value);
  if (!policy) throw new Error("Invalid data retention settings.");
  return policy;
}

export function decodeRetentionPreview(value: unknown): RetentionPreview {
  const count = (item: unknown): number => {
    if (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0)
      throw new Error("Invalid data retention preview.");
    return item;
  };
  const counts = (item: unknown): RetentionCounts => {
    if (!isDynamicRecord(item)) throw new Error("Invalid data retention preview.");
    return {
      threads: count(item.threads),
      memories: count(item.memories),
      main: count(item.main),
      channels: count(item.channels),
      runs: count(item.runs),
    };
  };
  if (!isDynamicRecord(value)) throw new Error("Invalid data retention preview.");
  return {
    archive: counts(value.archive),
    delete: counts(value.delete),
    files: count(value.files),
    fileBytes: count(value.fileBytes),
  };
}
