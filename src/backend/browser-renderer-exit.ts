import type { WebContents } from "electron";

export function endRenderer(contents: WebContents): void {
  const processId = contents.getOSProcessId();
  if (processId > 0 && processId !== process.pid && killProcess(processId)) return;
  contents.forcefullyCrashRenderer();
}

function killProcess(processId: number): boolean {
  try {
    return process.kill(processId, "SIGKILL");
  } catch {
    return false;
  }
}
