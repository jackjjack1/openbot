import { constants } from "node:fs";
import { type FileHandle, lstat, open, opendir, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { SETUP_HISTORY_LIMIT, type SetupHistoryProvider, type SetupHistorySummary } from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord, isString, isValueArray } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { antigravityGeminiHome } from "../backend/acp-flavor-antigravity";
import { claudeUserConfigDirectory } from "../backend/claude-user-config";
import { isMissingFileError } from "../backend/file-errors";
import { codexHomeDirectory } from "../backend/process-confinement";
import { setupHistorySummary } from "./setup-history-patterns";

const SAMPLE_BYTES = 256 * 1024;
const MAX_LEGACY_BYTES = 1024 * 1024;
const MAX_SESSION_FILES = 12;
const MAX_DIRECTORY_ENTRIES = 8192;
const MAX_PROMPT_CHARS = 1500;

interface LocalPrompt {
  text: string;
  time: number;
}

function historyIo<A>(run: (signal: AbortSignal) => Promise<A>) {
  return Effect.tryPromise({
    try: run,
    catch: (error) => (isMissingFileError(error) ? ("missing" as const) : ("unreadable" as const)),
  });
}

function providerHome(provider: SetupHistoryProvider) {
  switch (provider) {
    case "codex":
      return codexHomeDirectory();
    case "claude":
      return claudeUserConfigDirectory();
    case "antigravity":
      return antigravityGeminiHome(process.env);
  }
}

function contentText(content: unknown): string {
  if (isString(content)) return content;
  if (!isValueArray(content)) return "";
  return content
    .slice(0, 8)
    .map((part) => {
      if (isString(part)) return part;
      if (!isDynamicRecord(part) || !isString(part.text)) return "";
      return part.type === undefined || part.type === "text" || part.type === "input_text" ? part.text : "";
    })
    .join(" ");
}

function promptText(provider: SetupHistoryProvider, entry: DynamicRecord, index: boolean): string {
  if (index) {
    if (entry.role !== undefined && entry.role !== "user") return "";
    if (entry.type !== undefined && entry.type !== "user") return "";
    const text = provider === "codex" ? entry.text : entry.display;
    return isString(text) ? text : "";
  }
  switch (provider) {
    case "codex": {
      const payload = entry.payload;
      if (!isDynamicRecord(payload)) return "";
      if (entry.type === "event_msg" && payload.type === "user_message" && isString(payload.message))
        return payload.message;
      if (entry.type === "response_item" && payload.type === "message" && payload.role === "user")
        return contentText(payload.content);
      return "";
    }
    case "claude": {
      if (entry.type !== "user" || entry.isMeta || entry.isSidechain || entry.isCompactSummary) return "";
      const message = entry.message;
      if (!isDynamicRecord(message) || message.role !== "user") return "";
      return contentText(message.content);
    }
    case "antigravity": {
      if (entry.type === "user") return contentText(entry.content);
      if (entry.type !== "USER_INPUT" || entry.source !== "USER_EXPLICIT" || !isString(entry.content)) return "";
      return /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/u.exec(entry.content)?.[1] ?? "";
    }
  }
}

function parseEntry(text: string): DynamicRecord | null {
  try {
    const parsed = JSON.parse(text);
    return isDynamicRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function promptTime(entry: DynamicRecord, modified: number) {
  const timestamp = entry.timestamp ?? entry.ts;
  if (typeof timestamp === "number" && Number.isFinite(timestamp))
    return timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
  if (isString(timestamp) && timestamp.length <= 40) {
    const time = Date.parse(timestamp);
    if (Number.isFinite(time)) return time;
  }
  return modified;
}

function promptsIn(provider: SetupHistoryProvider, text: string, index: boolean, legacy: boolean, modified: number) {
  const prompts: LocalPrompt[] = [];
  function add(record: unknown) {
    if (!isDynamicRecord(record)) return;
    const prompt = promptText(provider, record, index).trim();
    if (
      !prompt ||
      prompt.startsWith("# AGENTS.md instructions") ||
      prompt.startsWith("<environment_context>") ||
      prompt.startsWith("OpenBot sent this private setup message") ||
      prompt.startsWith("[Request interrupted by user")
    )
      return;
    prompts.push({ text: prompt.slice(0, MAX_PROMPT_CHARS), time: promptTime(record, modified) });
  }
  if (legacy) {
    const entry = parseEntry(text);
    if (entry && isValueArray(entry.messages)) {
      for (const message of entry.messages.slice(-SETUP_HISTORY_LIMIT * 2).reverse()) add(message);
    }
  } else {
    const lines = text.split("\n");
    for (let i = lines.length - 1; i >= 0 && prompts.length < SETUP_HISTORY_LIMIT * 2; i--) {
      const line = lines[i];
      if (line && line.length <= 64 * 1024 && line.startsWith("{")) add(parseEntry(line));
    }
  }
  return prompts;
}

function readSample(file: FileHandle, size: number, legacy: boolean, index: boolean) {
  return historyIo(async () => {
    if (legacy && size > MAX_LEGACY_BYTES) return "";
    const bytes = legacy ? size : Math.min(SAMPLE_BYTES, size);
    const buffer = Buffer.alloc(bytes);
    if (size <= bytes) {
      const { bytesRead } = await file.read(buffer, 0, bytes, 0);
      return buffer.toString("utf8", 0, bytesRead);
    }
    const first = index ? 0 : 48 * 1024;
    const tail = bytes - first;
    const headRead = first ? await file.read(buffer, 0, first, 0) : { bytesRead: 0 };
    const tailRead = await file.read(buffer, first, tail, size - tail);
    const start = buffer.toString("utf8", 0, headRead.bytesRead);
    const end = buffer.toString("utf8", first, first + tailRead.bytesRead);
    const lineBreak = end.indexOf("\n");
    return start.slice(0, start.lastIndexOf("\n") + 1) + (lineBreak < 0 ? "" : end.slice(lineBreak + 1));
  });
}

const readPrompts = Effect.fnUntraced(function* (provider: SetupHistoryProvider, path: string, index: boolean) {
  const canonical = yield* historyIo(() => realpath(path));
  if (canonical !== path) return [];
  const info = yield* historyIo(() => lstat(path));
  if (!info.isFile() || !info.size) return [];
  const legacy = path.endsWith(".json");
  const text = yield* Effect.acquireUseRelease(
    historyIo(() => open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)),
    (file) =>
      Effect.gen(function* () {
        const current = yield* historyIo(() => file.stat());
        if (!current.isFile() || current.ino !== info.ino || current.dev !== info.dev) return "";
        return yield* readSample(file, current.size, legacy, index);
      }),
    (file) => historyIo(() => file.close()).pipe(Effect.ignore),
  );
  return promptsIn(provider, text, index, legacy, info.mtimeMs);
});

const recent = Effect.fnUntraced(
  function* (dir: string, kind: "file" | "directory", names: RegExp, limit: number, order: "time" | "name" = "time") {
    const canonical = yield* historyIo(() => realpath(dir));
    if (canonical !== dir) return [];
    const paths = yield* Effect.acquireUseRelease(
      historyIo(() => opendir(dir)),
      (directory) =>
        historyIo(async (signal) => {
          const children: string[] = [];
          for (let i = 0; i < MAX_DIRECTORY_ENTRIES && !signal.aborted; i++) {
            const entry = await directory.read();
            if (!entry) break;
            if ((kind === "directory" ? entry.isDirectory() : entry.isFile()) && names.test(entry.name))
              children.push(join(dir, entry.name));
          }
          return children;
        }),
      (directory) => historyIo(() => directory.close()).pipe(Effect.ignore),
    );
    if (order === "name") return paths.sort().reverse().slice(0, limit);
    const items = yield* Effect.forEach(
      paths,
      (path) =>
        historyIo(async () => ({ path, time: (await lstat(path)).mtimeMs })).pipe(
          Effect.catch(() => Effect.succeed({ path, time: 0 })),
        ),
      { concurrency: 32 },
    );
    return items
      .sort((a, b) => b.time - a.time)
      .slice(0, limit)
      .map((item) => item.path);
  },
  Effect.catch(() => Effect.succeed([])),
);

const sessionFiles = Effect.fnUntraced(function* (provider: SetupHistoryProvider, root: string) {
  const paths: string[] = [];
  if (provider === "codex") {
    const years = yield* recent(join(root, "sessions"), "directory", /^\d{4}$/u, 2, "name");
    for (const year of years) {
      for (const month of yield* recent(year, "directory", /^\d{2}$/u, 2, "name")) {
        for (const day of yield* recent(month, "directory", /^\d{2}$/u, 4, "name")) {
          paths.push(...(yield* recent(day, "file", /^rollout-.*\.jsonl$/u, MAX_SESSION_FILES)));
          if (paths.length >= MAX_SESSION_FILES) return paths.slice(0, MAX_SESSION_FILES);
        }
      }
    }
  } else if (provider === "claude") {
    for (const project of yield* recent(join(root, "projects"), "directory", /./u, 8)) {
      paths.push(...(yield* recent(project, "file", /^[\w-]+\.jsonl$/u, 4)));
      if (paths.length >= MAX_SESSION_FILES) break;
    }
  } else {
    const conversations = yield* recent(join(root, "antigravity-cli", "brain"), "directory", /^[a-f0-9-]{36}$/iu, 6);
    for (const conversation of conversations) {
      const logs = join(conversation, ".system_generated", "logs");
      paths.push(...(yield* recent(logs, "file", /^transcript(?:_full)?\.jsonl$/u, 1)));
    }
    for (const project of yield* recent(join(root, "tmp"), "directory", /./u, 8)) {
      paths.push(...(yield* recent(join(project, "chats"), "file", /^session-.*\.jsonl?$/u, 4)));
      if (paths.length >= MAX_SESSION_FILES) break;
    }
  }
  return paths.slice(0, MAX_SESSION_FILES);
});

export const analyzeSetupHistory = Effect.fn("Setup.analyzeHistory")(
  function* (provider: SetupHistoryProvider): Effect.fn.Return<SetupHistorySummary | null> {
    const home = providerHome(provider);
    if (!isAbsolute(home)) return null;
    const root = yield* historyIo(() => realpath(home)).pipe(
      Effect.catch((failure) => Effect.succeed(failure === "missing" ? resolve(home) : null)),
    );
    if (!root) return null;
    const index =
      provider === "antigravity" ? join(root, "antigravity-cli", "history.jsonl") : join(root, "history.jsonl");
    let unreadable = false;
    function collect(path: string, fromIndex: boolean) {
      return readPrompts(provider, path, fromIndex).pipe(
        Effect.catch((failure) => {
          if (failure === "unreadable") unreadable = true;
          return Effect.succeed([]);
        }),
      );
    }
    const prompts: LocalPrompt[] = yield* collect(index, true);
    for (const path of yield* sessionFiles(provider, root)) {
      prompts.push(...(yield* collect(path, false)));
    }
    if (!prompts.length && unreadable) return null;
    prompts.sort((a, b) => b.time - a.time);
    return setupHistorySummary(prompts.map((prompt) => prompt.text));
  },
  Effect.timeoutOrElse({ duration: 1500, orElse: () => Effect.succeed(null) }),
);
