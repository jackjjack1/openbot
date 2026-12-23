import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";

const WINDOW_READ_TOOL = "get_window_state";
const ZOOM_TOOL = "zoom";
const SCRIPT_TOOL = "run_script";
const UNMARKED_PICTURE_TOOLS = new Set([ZOOM_TOOL, SCRIPT_TOOL, "verify_state"]);
const WINDOW_PICTURE_TOOLS = new Set([WINDOW_READ_TOOL, "run_steps", ...UNMARKED_PICTURE_TOOLS]);
const PICTURE_FILE_OPTION = "screenshot_out_file";
const ZOOM_CAPTION = "✅ Zoomed region captured";

const PICTURE_FIELDS = new Set([
  "screenshot_width",
  "screenshot_height",
  "screenshot_original_width",
  "screenshot_frame_valid",
  "screenshot_mime_type",
  "screenshot_file_path",
  "screenshot_composited",
  "frame_scale",
  "capture_id",
]);

const LOCKED_SCREEN_NOTE =
  "screenshot unavailable: Windows is locked, runs the screen saver, or shows a secure prompt (UAC), so the picture can show that screen and not the app. OpenBot removed the picture. Do not take it again now, and do not describe what the app shows from a picture. Tell the user in one plain sentence that the computer is locked, and that you can try again after they unlock it. The window text in this answer, if any, comes from the app.";
const LOCKED_SCREEN_FILE_NOTE = " The image file that this call wrote has the same problem: do not use or send it.";

export function takesWindowPicture(tool: string): boolean {
  return WINDOW_PICTURE_TOOLS.has(tool);
}

export function writesPictureInScript(tool: string, line: string): boolean {
  return tool === SCRIPT_TOOL && line.includes(PICTURE_FILE_OPTION);
}

export function withoutLockedScreenPicture(
  tool: string,
  answer: DynamicRecord,
  scriptWritesPicture = false,
): DynamicRecord | null {
  const result = answer.ok === true && isDynamicRecord(answer.result) ? answer.result : null;
  if (!result || !Array.isArray(result.content)) return null;
  const content: readonly unknown[] = result.content;
  if (UNMARKED_PICTURE_TOOLS.has(tool)) {
    if (!scriptWritesPicture && !content.some(isPicture)) return null;
    const note = textItem(scriptWritesPicture ? LOCKED_SCREEN_NOTE + LOCKED_SCREEN_FILE_NOTE : LOCKED_SCREEN_NOTE);
    if (tool === ZOOM_TOOL) return { ...answer, result: { content: [note], isError: true } };
    return { ...answer, result: { ...result, content: [...content.filter((item) => !isPicture(item)), note] } };
  }
  const structured = isDynamicRecord(result.structuredContent) ? result.structuredContent : {};
  const state = windowStateIn(structured);
  const copiedFromScreen = state.screenshot_composited === true;
  const kept = withoutZooms(copiedFromScreen ? withoutWindowPicture(content, state.screenshot_file_path) : content);
  if (!copiedFromScreen && kept.length === content.length) return null;
  const note =
    copiedFromScreen && typeof state.screenshot_file_path === "string"
      ? LOCKED_SCREEN_NOTE + LOCKED_SCREEN_FILE_NOTE
      : LOCKED_SCREEN_NOTE;
  return {
    ...answer,
    result: {
      ...result,
      content: [...kept, textItem(note)],
      ...(copiedFromScreen ? { structuredContent: withoutPictureFields(structured, note) } : {}),
      ...(tool === WINDOW_READ_TOOL && kept.length === 0 ? { isError: true } : {}),
    },
  };
}

function windowStateIn(structured: DynamicRecord): DynamicRecord {
  const { observation } = structured;
  return isDynamicRecord(observation) && isDynamicRecord(observation.state) ? observation.state : structured;
}

function withoutPictureFields(structured: DynamicRecord, note: string): DynamicRecord {
  const { observation } = structured;
  if (isDynamicRecord(observation) && isDynamicRecord(observation.state))
    return { ...structured, observation: { ...observation, state: withoutPictureFields(observation.state, note) } };
  const kept = Object.entries(structured).filter(([key]) => !PICTURE_FIELDS.has(key));
  return { ...Object.fromEntries(kept), screenshot_error: note };
}

function withoutWindowPicture(content: readonly unknown[], filePath: unknown): readonly unknown[] {
  if (typeof filePath === "string")
    return content.filter((item) => !textOf(item)?.endsWith(`screenshot written to ${filePath}`));
  const picture = content.findIndex(isPicture);
  return content.filter((_item, index) => index !== picture);
}

function withoutZooms(content: readonly unknown[]): readonly unknown[] {
  const isCaption = (item: unknown) => textOf(item)?.startsWith(ZOOM_CAPTION) === true;
  return content.filter((item, index) => !isCaption(item) && !(isPicture(item) && isCaption(content[index + 1])));
}

function isPicture(item: unknown): boolean {
  return isDynamicRecord(item) && item.type === "image";
}

function textOf(item: unknown): string | null {
  return isDynamicRecord(item) && item.type === "text" && typeof item.text === "string" ? item.text : null;
}

function textItem(text: string): DynamicRecord {
  return { type: "text", text };
}
