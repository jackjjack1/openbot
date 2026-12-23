import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { ChannelMemory } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { withTransaction } from "./database/sqlite-transaction";
import { MemoryStore, type MemoryTables, normalizeMemoryText } from "./memory-store";
import type { OpenBotDatabase } from "./openbot-database";

const CHANNEL_MEMORY_TABLES: MemoryTables = {
  table: "projection_channel_memories",
  ownerColumn: "channel_id",
  ownerKey: "channelId",
  aggregateType: "channel-memory",
  limit: () => INPUT_LIMITS.channelMemories,
  limitMessage: (limit) => sourceText("error.backend.channelMemoryLimit", { limit }),
};

export class ChannelMemoryStore extends MemoryStore {
  constructor(database: OpenBotDatabase) {
    super(database, CHANNEL_MEMORY_TABLES);
  }

  override list(channelId: string): ChannelMemory[] {
    return super.list(channelId).map((memory) => ({ ...memory, channelId }));
  }

  override get(channelId: string, memoryId: string): ChannelMemory | null {
    const memory = super.get(channelId, memoryId);
    return memory && { ...memory, channelId };
  }

  override createManual(channelId: string, text: string): ChannelMemory {
    return { ...super.createManual(channelId, text), channelId };
  }

  override updateManual(channelId: string, memoryId: string, text: string): ChannelMemory {
    return { ...super.updateManual(channelId, memoryId, text), channelId };
  }

  saveFromTool(
    channelId: string,
    text: string,
    sourceTurnId: string,
    commandId: string,
    forgetMemoryIds: readonly string[] = [],
  ): ChannelMemory {
    return withTransaction(this.database.connection, () => {
      for (const memoryId of forgetMemoryIds) this.delete(channelId, memoryId);
      const memory = this.saveAutomaticEntry(channelId, { text, sourceTurnId, commandId });
      if (!memory) throw new Error(sourceText("error.backend.memoryGone"));
      return { ...memory, channelId };
    });
  }

  memoriesWhenFullFor(channelId: string, text: string, forgetting: number): ChannelMemory[] | null {
    if (this.count(channelId) - forgetting < this.limit()) return null;
    if (this.findByNormalizedText(channelId, normalizeMemoryText(text.trim()))) return null;
    return this.list(channelId);
  }

  deleteByText(channelId: string, text: string): boolean {
    const target = text.trim();
    const memories = this.list(channelId);
    const lower = target.toLowerCase();
    let match: ChannelMemory | undefined;
    for (const memory of memories) {
      if (memory.text === target) return this.delete(channelId, memory.id);
      if (!match && memory.text.toLowerCase() === lower) match = memory;
    }
    const memory = match ?? onlySimilar(memories, target);
    return memory ? this.delete(channelId, memory.id) : false;
  }
}

function onlySimilar(entries: ChannelMemory[], target: string): ChannelMemory | undefined {
  const folded = foldMemoryText(target);
  const similar = entries.filter((entry) => foldMemoryText(entry.text) === folded);
  return similar.length === 1 ? similar[0] : undefined;
}

function foldMemoryText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u2018-\u201f"`]/gu, "'")
    .replace(/[\u2010-\u2015\u2212]/gu, "-")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}
