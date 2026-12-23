import type { AppTextKey, AppTranslate } from "@openbot/i18n";
import type { AgentMessage } from "../../data";

const LABEL_KEYS: ReadonlyMap<string, AppTextKey> = new Map([
  ["status", "chat.teammateReply.status"],
  ["result", "chat.teammateReply.result"],
  ["evidence", "chat.teammateReply.evidence"],
  ["unblock", "chat.teammateReply.unblock"],
  ["next", "chat.teammateReply.next"],
]);

const STATUS_KEYS: ReadonlyMap<string, AppTextKey> = new Map([
  ["done", "chat.teammateReply.done"],
  ["partial", "chat.teammateReply.partial"],
  ["blocked", "chat.teammateReply.blocked"],
  ["paused", "chat.teammateReply.paused"],
  ["no reply", "chat.teammateReply.noReply"],
]);

const LABEL_LINE = /^( {0,3}[*_]*)(Status|Result|Evidence|Unblock|Next)([*_]*:[*_]*)([^\n]*)$/u;
const STATUS_VALUE = /^(\s*[*_`]*)(done|partial|blocked|paused|no reply)\b/iu;
const STATUS_LINE =
  /^ {0,3}[*_]*Status[*_]*:[*_]*[ \t]*[*_`]*(?:[Dd]one|[Pp]artial|[Bb]locked|[Pp]aused|[Nn]o reply)\b/mu;
const FENCE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/u;

export function teammateTurnIds(messages: readonly AgentMessage[]): ReadonlySet<string> {
  return new Set(
    messages.flatMap((message) =>
      message.turnId && message.exchange?.direction === "incoming" ? [message.turnId] : [],
    ),
  );
}

export function localizeTeammateAnswer(
  message: AgentMessage,
  teammateTurns: ReadonlySet<string>,
  t: AppTranslate,
): AgentMessage {
  if (!message.turnId || !teammateTurns.has(message.turnId)) return message;
  return localizeAgentAnswer(message, t);
}

export function localizeAgentAnswer(message: AgentMessage, t: AppTranslate): AgentMessage {
  if (message.author !== "agent" || message.exchange) return message;
  const body = localizeTeammateReply(message.body, t);
  return body === message.body ? message : { ...message, body };
}

export function localizeTeammateReply(body: string, t: AppTranslate): string {
  if (!STATUS_LINE.test(body)) return body;
  let fence: string | null = null;
  return body
    .split("\n")
    .map((line) => {
      const inCode = fence !== null;
      fence = nextFence(line, fence);
      return inCode || fence !== null ? line : localizedLabelLine(line, t);
    })
    .join("\n");
}

function nextFence(line: string, open: string | null): string | null {
  const [, marker = "", info = ""] = FENCE.exec(line) ?? [];
  if (!marker) return open;
  if (open === null) return marker.startsWith("`") && info.includes("`") ? null : marker;
  const closes = marker[0] === open[0] && marker.length >= open.length && info.trim() === "";
  return closes ? null : open;
}

function localizedLabelLine(line: string, t: AppTranslate): string {
  const [, lead = "", name = "", colon = "", rest = ""] = LABEL_LINE.exec(line) ?? [];
  const label = name.toLowerCase();
  const key = LABEL_KEYS.get(label);
  if (!key) return line;
  return `${lead}${t(key)}${colon}${label === "status" ? localizedStatus(rest, t) : rest}`;
}

function localizedStatus(value: string, t: AppTranslate): string {
  return value.replace(STATUS_VALUE, (match, lead: string, status: string) => {
    const key = STATUS_KEYS.get(status.toLowerCase());
    return key ? `${lead}${t(key)}` : match;
  });
}
