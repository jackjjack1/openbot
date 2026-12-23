import {
  DEFAULT_RETENTION_POLICY,
  parseRetentionPolicy,
  type RetentionPolicy,
  type RetentionPreview,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import type { RetentionFailed } from "../backend/retention/retention-sweep";
import { type PreferenceFileFailure, PreferenceStore } from "./preference-file";

export function createRetentionPolicyStore(path: string): PreferenceStore<RetentionPolicy> {
  return new PreferenceStore({
    path,
    defaultValue: DEFAULT_RETENTION_POLICY,
    decode: (parsed) => (isDynamicRecord(parsed) && parsed.version === 1 ? parseRetentionPolicy(parsed) : null),
  });
}

export interface RetentionSetting {
  get(): RetentionPolicy;
  set(policy: RetentionPolicy): Effect.Effect<RetentionPolicy, PreferenceFileFailure>;
  preview(policy: RetentionPolicy): Effect.Effect<RetentionPreview, RetentionFailed>;
}

export function retentionSetting(
  store: PreferenceStore<RetentionPolicy>,
  agents: {
    retentionChanged(): void;
    previewRetention(policy: RetentionPolicy): Effect.Effect<RetentionPreview, RetentionFailed>;
  },
): RetentionSetting {
  return {
    get: () => store.get(),
    set: (policy) => store.set(policy).pipe(Effect.tap(() => Effect.sync(() => agents.retentionChanged()))),
    preview: (policy) => agents.previewRetention(policy),
  };
}
