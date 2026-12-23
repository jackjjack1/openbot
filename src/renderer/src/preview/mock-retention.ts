import { emptyRetentionCounts, type RetentionPolicy, type RetentionPreview } from "@openbot/contracts/ipc";

const AGES = {
  threads: [18, 35, 47, 9],
  memories: [24, 54, 8],
  main: [38, 44, 12],
  channels: [56, 33, 3],
  runs: [42, 30, 12, 4],
} as const;

export function mockRetentionPreview(policy: RetentionPolicy): RetentionPreview {
  const preview: RetentionPreview = {
    archive: emptyRetentionCounts(),
    delete: emptyRetentionCounts(),
    files: 0,
    fileBytes: 0,
  };
  for (const kind of policy.kinds) {
    const archives = kind === "threads" || kind === "memories";
    preview.delete[kind] = AGES[kind].filter((age) => age >= policy.deleteDays).length;
    if (archives)
      preview.archive[kind] = AGES[kind].filter((age) => age >= policy.archiveDays && age < policy.deleteDays).length;
    if (policy.files && kind !== "memories") preview.files += preview.delete[kind];
  }
  preview.fileBytes = preview.files * 2_400_000;
  return preview;
}
