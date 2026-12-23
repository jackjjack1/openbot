import { isDynamicRecord } from "@openbot/contracts/runtime-values";

const FILE_BLOCK_OUTPUT =
  /\bApplication Control policy has blocked this file\b|\berror: 4551(?!\d).*\.(?:node|dll|exe)\b/iu;

export function reportsWindowsFileBlock(output: string): boolean {
  return process.platform === "win32" && FILE_BLOCK_OUTPUT.test(output);
}

export function isWindowsFileBlock(cause: unknown): boolean {
  if (process.platform !== "win32" || !isDynamicRecord(cause)) return false;
  const spawnBlocked =
    cause.code === "UNKNOWN" && typeof cause.syscall === "string" && cause.syscall.startsWith("spawn");
  return spawnBlocked || (typeof cause.stderr === "string" && reportsWindowsFileBlock(cause.stderr));
}
