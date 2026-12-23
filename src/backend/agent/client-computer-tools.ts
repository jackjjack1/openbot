import { type DynamicRecord, isBoolean, isNumber, isString } from "@openbot/contracts/runtime-values";
import {
  CLIENT_COMPUTER_FAILURE_CODES,
  CLIENT_COMPUTER_LIMITS,
  type ClientComputerCommand,
  type ClientComputerFailureCode,
  type ClientComputerInfo,
  type ClientComputerResult,
  clientComputerNeedsComputerUse,
  decodeClientComputerCommand,
} from "@openbot/contracts/team-protocol/client-computer-v1";
import { redactText } from "@openbot/logging";
import { Effect, Schema } from "effect";
import { type DynamicToolResult, isRecord } from "../protocol";

export const USER_COMPUTER_TOOL = "user_computer";

export const USER_COMPUTER_ACTIONS = [
  "run",
  "read_file",
  "write_file",
  "list_directory",
  "open",
  "screenshot",
  "list_machines",
  "rename_machine",
  "computer_tools",
  "computer_use",
] as const;

type UserComputerAction = (typeof USER_COMPUTER_ACTIONS)[number];

export class ClientComputerFailed extends Schema.TaggedError<ClientComputerFailed>()("ClientComputerFailed", {
  code: Schema.Literals(CLIENT_COMPUTER_FAILURE_CODES),
  message: Schema.String,
}) {}

export interface ClientComputer {
  computers(memberId: string): readonly ClientComputerInfo[];
  call(
    memberId: string,
    computerId: string,
    agent: { id: string; name: string },
    command: ClientComputerCommand,
  ): Effect.Effect<ClientComputerResult, ClientComputerFailed>;
}

const SHARING_STEPS =
  "in the OpenBot desktop app on that computer, open the server that runs you, then Server settings > General > Your computer, and make sure that Share this computer with agents is on. The desktop app and this server must be version 0.90.0 or later. The web app and the phone app do not have this switch.";

const NOT_REACHABLE = `This server cannot reach a computer of the person who sent this message now. Sharing can be off for this server, or the computer can be offline or have OpenBot closed. Tell the person: ${SHARING_STEPS} If it is already on, they can try again in a minute. That section does not show for a server that runs on the same computer, because its agents already run there: when the person means the computer that runs you, use your own shell, files and browser for it, with no sharing. When you do not know which computer they mean, ask. Do not try another way to reach another computer.`;

const NOT_PERSON_TURN =
  "This turn cannot use the person's computer, and sharing is not the cause. A shared computer works only in a turn whose messages all come from the one person who shares it, and this turn did not come only from that person (for example, it also holds a message from another agent, a routine or another person). Tell the person to send the request again in their own message. Do not try another way to reach their computer.";

const IN_CHANNEL = `${USER_COMPUTER_TOOL} does not work in a channel, because all members read it. Ask the person to send this request to you in your direct chat, where you can use the computer that they share. Do not try another way to reach their computer.`;

const SENT_HERE = `The person sent this message from OpenBot on the computer that runs you, so you already run on that computer: use your own shell, files and browser for it, with no sharing. No other computer of theirs is shared with this server now. When they mean another computer, tell them: ${SHARING_STEPS} Do not try another way to reach that computer.`;

const FAILURES: Record<ClientComputerFailureCode, string> = {
  denied: "The person denied this action on their computer. Do not try it again in another way; tell the person.",
  "not-shared": NOT_REACHABLE,
  "not-found": "The file or folder does not exist on the person's computer.",
  timeout: "The person's computer sent no answer in time. The person may not have answered the approval request.",
  failed: "The action failed on the person's computer.",
};

function failureText(error: ClientComputerFailed): string {
  if (!error.message) return FAILURES[error.code];
  return `${FAILURES[error.code]} ${redactText(error.message)}`;
}

function failure(text: string): DynamicToolResult {
  return { success: false, contentItems: [{ type: "inputText", text }] };
}

function personTurn(requesters: readonly string[] | null): requesters is readonly string[] {
  return requesters !== null && requesters.length <= 1;
}

function optionalText(value: unknown): string | null {
  return isString(value) && value.trim() ? value : null;
}

function runTimeout(value: unknown): number {
  if (!isNumber(value) || !Number.isFinite(value)) return CLIENT_COMPUTER_LIMITS.runDefaultMs;
  return Math.min(CLIENT_COMPUTER_LIMITS.runMaxMs, Math.max(CLIENT_COMPUTER_LIMITS.runMinMs, Math.round(value)));
}

function decodedCommand(args: DynamicRecord): ClientComputerCommand {
  switch (args.action) {
    case "run":
      return decodeClientComputerCommand({
        kind: "run",
        command: args.command,
        cwd: optionalText(args.cwd),
        timeoutMs: runTimeout(args.timeoutMs),
      });
    case "read_file":
    case "list_directory":
      return decodeClientComputerCommand({ kind: args.action, path: args.path });
    case "write_file":
      return decodeClientComputerCommand({
        kind: "write_file",
        path: args.path,
        text: args.text,
        append: isBoolean(args.append) && args.append,
      });
    case "open":
      return decodeClientComputerCommand({ kind: "open", target: args.target });
    case "rename_machine":
      return decodeClientComputerCommand({ kind: "rename", name: args.name });
    case "computer_tools":
      return decodeClientComputerCommand({ kind: "computer_tools", tool: optionalText(args.tool)?.trim() ?? null });
    case "computer_use":
      return decodeClientComputerCommand({ kind: "computer_use", tool: args.tool, arguments: args.arguments ?? {} });
    default:
      return { kind: "screenshot" };
  }
}

const USAGE: Record<Exclude<UserComputerAction, "list_machines">, string> = {
  run: `run needs command (at most ${CLIENT_COMPUTER_LIMITS.command} characters); cwd and timeoutMs are optional.`,
  read_file: "read_file needs path.",
  write_file: `write_file needs path and text (at most ${CLIENT_COMPUTER_LIMITS.writeText} characters); append is optional.`,
  list_directory: "list_directory needs path.",
  open: "open needs target: an http, https or mailto URL, or a file or folder path.",
  screenshot: "screenshot takes no other arguments.",
  rename_machine: `rename_machine needs name (1 to ${CLIENT_COMPUTER_LIMITS.name} characters).`,
  computer_tools: "computer_tools takes an optional tool: a Computer Use tool name, to get its full input schema.",
  computer_use: `computer_use needs tool (a Computer Use tool name from computer_tools) and arguments (an object, at most ${CLIENT_COMPUTER_LIMITS.toolArguments} characters as JSON).`,
};

const VISIBLE_TEXT = "Text must not hold NUL or invisible format characters, such as bidirectional controls.";

const PLATFORM_NAMES = { darwin: "macOS", win32: "Windows", linux: "Linux" } as const;

function describedComputer(computer: ClientComputerInfo): string {
  const access = computer.access === "full" ? "full access" : "asks the person before each action";
  const computerUse = computer.computerUse ? ", Computer Use" : "";
  return `"${computer.name}" (${PLATFORM_NAMES[computer.platform]}, home folder ${computer.home}, shell ${computer.shell}, ${access}${computerUse})`;
}

function sameName(left: string, right: string): boolean {
  const normal = (value: string) => value.replace(/\s+/gu, " ").trim().toLowerCase();
  return normal(left) === normal(right);
}

function computerNames(computers: readonly ClientComputerInfo[]): string {
  return computers.map((computer) => `"${computer.name}"`).join(", ");
}

function chosenComputer(computers: readonly ClientComputerInfo[], machine: unknown): ClientComputerInfo | string {
  const wanted = optionalText(machine)?.trim();
  if (!wanted) {
    const [only] = computers;
    if (only && computers.length === 1) return only;
    return `The person shares ${computers.length} computers: ${computerNames(computers)}. Give machine: the name of the computer to use.`;
  }
  const exact = computers.filter((computer) => computer.id === wanted);
  const named = exact.length ? exact : computers.filter((computer) => sameName(computer.name, wanted));
  const [match] = named;
  if (match && named.length === 1) return match;
  if (named.length > 1)
    return `More than one shared computer has the name "${wanted}". Give machine as one of these ids: ${named.map((computer) => computer.id).join(", ")}.`;
  return `No shared computer has the name "${wanted}". The shared computers are ${computerNames(computers)}.`;
}

function machinesText(computers: readonly ClientComputerInfo[]): string {
  return computers.map((computer) => `${describedComputer(computer)}, id ${computer.id}`).join("\n");
}

function userComputerCommand(args: unknown): ClientComputerCommand | string {
  const actions = USER_COMPUTER_ACTIONS.join(", ");
  if (!isRecord(args)) return `Give action: one of ${actions}.`;
  const action = USER_COMPUTER_ACTIONS.find((name) => name === args.action);
  if (!action) return `action must be one of ${actions}.`;
  if (action === "list_machines") return "list_machines does not run a command.";
  try {
    return decodedCommand(args);
  } catch {
    return action === "screenshot" ||
      action === "rename_machine" ||
      action === "computer_tools" ||
      action === "computer_use"
      ? USAGE[action]
      : `${USAGE[action]} ${VISIBLE_TEXT}`;
  }
}

function resultItems(result: ClientComputerResult): DynamicToolResult["contentItems"] {
  return [
    ...(result.text ? [{ type: "inputText" as const, text: result.text }] : []),
    ...(result.image ? [{ type: "inputImage" as const, imageUrl: `data:image/jpeg;base64,${result.image}` }] : []),
  ];
}

function renameCheck(
  computers: readonly ClientComputerInfo[],
  target: ClientComputerInfo,
  name: string,
): DynamicToolResult | null {
  if (target.name === name)
    return {
      success: true,
      contentItems: [{ type: "inputText", text: `The computer already has the name "${name}".` }],
    };
  const taken = computers.find((computer) => computer.id !== target.id && sameName(computer.name, name));
  if (taken) return failure(`Another shared computer already has the name "${taken.name}". Choose a different name.`);
  return null;
}

const COMPUTER_USE_NOTE = `A computer marked Computer Use also lets you control its apps with the mouse and keyboard through two more ${USER_COMPUTER_TOOL} actions (they are not separate tools): first action computer_tools once, for the Computer Use tool names; then action computer_use with tool (one of those names) and arguments (an object), such as get_window_state before click or type_text. For their signed-in Chrome, use get_guide topic browser and get_browser_state on that computer. Use browser_prepare with existing_profile only on request. Only the person can enable access in Settings > Computer Use there. The person sees your cursor and glow on their screen and can stop you.`;

export const MACOS_UNRESOLVED_WINDOW_RULE =
  "When a read has degraded_reason ax_window_unresolved, or a pixel action is refused with reason window_never_read, the driver kept no screenshot frame for that window: call get_window_state on it again with include_accessibility_tree false and include_screenshot true, and take x,y from that screenshot.";

const WINDOWS_COVERED_BROWSER_NOTE =
  "On a Windows computer, a window picture of Chrome, Edge or another Chromium app can show a blank page while other windows cover the app, with no error. Take it without screenshot_out_file, and look at it before you attach or describe it. When the page is blank, use get_browser_state with include_screenshot true, or bring_to_front and a new window picture; the app needs about a second to draw, so try that picture twice. When it stays blank, do not send it: ask the person to uncover that window.";

function computerUseMissing(computer: ClientComputerInfo): string {
  return `Computer Use is not available on "${computer.name}". The person must update OpenBot on that computer and set up Computer Use there. You can still use the other actions.`;
}

export function userComputerTurnNote(computers: readonly ClientComputerInfo[]): string {
  const list = computers.map(describedComputer).join("; ");
  const shared =
    computers.length === 1
      ? `The person who sent this message shares their own computer with you: ${list}.`
      : `The person who sent this message shares ${computers.length} of their own computers with you: ${list}. Give machine (the computer's name) in each call.`;
  return [
    shared,
    `To use it, call openbot.tool_call with tool "openbot.${USER_COMPUTER_TOOL}" and an action: run (a shell command), read_file, write_file, list_directory, open (a URL or a file in the person's apps), screenshot, list_machines, or rename_machine (with name) when the person asks to rename a computer.`,
    "Your own shell, files and browser are on the server, not on these computers. Use user_computer when the person asks about their computer, its files, apps or browser. A denied action is final.",
    ...(computers.some((computer) => computer.computerUse) ? [COMPUTER_USE_NOTE] : []),
    ...(computers.some((computer) => computer.computerUse && computer.platform === "win32")
      ? [WINDOWS_COVERED_BROWSER_NOTE]
      : []),
    ...(computers.some((computer) => computer.computerUse && computer.platform === "darwin")
      ? [`For Computer Use on a Mac: ${MACOS_UNRESOLVED_WINDOW_RULE}`]
      : []),
  ].join(" ");
}

export const runUserComputerTool = Effect.fn("runUserComputerTool")(function* (
  computer: ClientComputer | null,
  requesters: readonly string[] | null,
  agent: { id: string; name: string },
  args: unknown,
  place: "chat" | "channel" = "chat",
  sentHere = false,
) {
  if (place === "channel") return failure(IN_CHANNEL);
  if (!computer) return failure(NOT_REACHABLE);
  if (!personTurn(requesters)) return failure(NOT_PERSON_TURN);
  const [memberId] = requesters;
  const computers = memberId === undefined ? [] : computer.computers(memberId);
  const namesComputer = isRecord(args) && optionalText(args.machine) !== null;
  if (sentHere && computers.length === 0 && !namesComputer) return failure(SENT_HERE);
  if (memberId === undefined || computers.length === 0) return failure(NOT_REACHABLE);
  if (isRecord(args) && args.action === "list_machines")
    return { success: true, contentItems: [{ type: "inputText", text: machinesText(computers) }] };
  const command = userComputerCommand(args);
  if (isString(command)) return failure(command);
  const target = chosenComputer(computers, isRecord(args) ? args.machine : undefined);
  if (isString(target)) return failure(target);
  if (clientComputerNeedsComputerUse(command) && !target.computerUse) return failure(computerUseMissing(target));
  if (command.kind === "rename") {
    const renamed = renameCheck(computers, target, command.name);
    if (renamed) return renamed;
  }
  return yield* computer.call(memberId, target.id, agent, command).pipe(
    Effect.map((result): DynamicToolResult => {
      const items = resultItems(result);
      return { success: true, contentItems: items.length ? items : [{ type: "inputText", text: "Done." }] };
    }),
    Effect.catchTag("ClientComputerFailed", (error) => Effect.succeed(failure(failureText(error)))),
  );
});
