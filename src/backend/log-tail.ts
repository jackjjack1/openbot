import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";

const LOG_TAIL_BYTES = 128 * 1024;

export async function readLogTail(path: string): Promise<string[] | null> {
  if (!(await lstat(path)).isFile()) return null;
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || !info.size) return null;
    const length = Math.min(LOG_TAIL_BYTES, info.size);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, info.size - length);
    if (bytesRead !== length) return null;
    const lines = buffer.toString("utf8").split(/\r?\n/u);
    if (length < info.size) lines.shift();
    return lines;
  } finally {
    await file.close();
  }
}
