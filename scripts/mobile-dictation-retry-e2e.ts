import { mock } from "bun:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import type { VoiceServerRoutes } from "@openbot/contracts/ipc";
import { createOpenBotLogger } from "@openbot/logging";
import { createDictationScreen } from "../apps/mobile/scripts/dictation-screen";

const root = resolve(import.meta.dirname, "..");
const mobile = join(root, "apps/mobile/src");
const out = join(root, ".openbot-build/mobile-dictation-retry-e2e");
const logger = createOpenBotLogger("mobile-dictation-retry-e2e");
const require = createRequire(import.meta.url);
const { JSDOM }: { JSDOM: new () => { window: Window } } = require("jsdom");
const dom = new JSDOM();
Object.assign(globalThis, { window: dom.window, document: dom.window.document, __DEV__: false });

const GROQ_API = "https://api.groq.com/openai/v1";
const GROQ_STOP_TIMEOUT_MS = 65_000;
const SHORT_STOP_TIMEOUT_MS = 400;
const nativeSetTimeout = globalThis.setTimeout;
Object.assign(globalThis, {
  requestIdleCallback: (run: () => void) => nativeSetTimeout(run, 0),
  cancelIdleCallback: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  setTimeout: (run: () => void, delay?: number) =>
    nativeSetTimeout(run, delay === GROQ_STOP_TIMEOUT_MS ? SHORT_STOP_TIMEOUT_MS : delay),
});

type Answer = { status: number; text?: string } | "drop" | "stall";
const answers: Answer[] = [];
const recordings: string[] = [];
let hold: ReturnType<typeof Promise.withResolvers<void>> | undefined;

async function answerRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const form = await new Response(Buffer.concat(chunks), {
    headers: { "Content-Type": request.headers["content-type"] ?? "" },
  }).formData();
  const file = form.get("file");
  assert.ok(file instanceof Blob);
  recordings.push(Buffer.from(await file.arrayBuffer()).toString("base64"));
  const answer = answers.shift();
  assert.ok(answer, "The app sent a request that the test did not expect.");
  if (hold) await hold.promise;
  if (answer === "drop") {
    request.socket.destroy();
    return;
  }
  if (answer === "stall") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.write("{");
    return;
  }
  response.writeHead(answer.status, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ text: answer.text ?? "" }));
}

const server = createServer((request, response) => void answerRequest(request, response));
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const bound = server.address();
assert.ok(bound && typeof bound === "object");
const address = `http://127.0.0.1:${bound.port}/v1`;

class PhoneFile extends Blob {
  content = new Uint8Array();
  exists = false;
  constructor() {
    super([]);
  }
  async write(bytes: Uint8Array): Promise<void> {
    this.content = new Uint8Array(bytes);
    this.exists = true;
  }
  delete(): void {
    this.exists = false;
  }
}
const NativeFormData = globalThis.FormData;
class PhoneFormData extends NativeFormData {
  override append(name: string, value: string | Blob, filename?: string): void {
    if (value instanceof PhoneFile) super.append(name, new Blob([value.content]), filename);
    else if (typeof value === "string") super.append(name, value);
    else super.append(name, value, filename);
  }
}
Object.assign(globalThis, { FormData: PhoneFormData });

interface VoiceDictation {
  phase: "idle" | "starting" | "listening" | "stopping";
  start: (base: string) => boolean;
  finish: () => Promise<string>;
}
interface ComposerDictation {
  phase: VoiceDictation["phase"];
  busy: boolean;
  start: () => boolean;
  finish: () => Promise<boolean>;
  finishDraft: () => Promise<string | null>;
}
interface StateSheet {
  id: number;
  message?: string;
  actions: { label: string; onPress?: () => void }[];
}
interface CaptureEvent {
  pcm?: string;
}
interface SheetButton {
  text?: string;
  style?: "cancel";
  onPress?: () => void;
}
const listeners = new Map<string, Set<(event: CaptureEvent) => void>>();
function emit(name: string, event: CaptureEvent): void {
  for (const listener of listeners.get(name) ?? []) listener(event);
}
const speech = {
  addListener(name: string, listener: (event: CaptureEvent) => void) {
    const group = listeners.get(name) ?? new Set();
    group.add(listener);
    listeners.set(name, group);
    return { remove: () => group.delete(listener) };
  },
  startCapture: async () => {},
  finishCapture: () => queueMicrotask(() => emit("onCaptureEnd", {})),
  cancelCapture: () => {},
};
const granted = { granted: true };
const recognizer = {
  addListener: () => ({ remove: () => {} }),
  isRecognitionAvailable: () => true,
  getMicrophonePermissionsAsync: async () => granted,
  getPermissionsAsync: async () => granted,
  getSupportedLocales: async () => ({ locales: ["en-US"], installedLocales: ["en-US"] }),
};
const nativeModules = new Map<string, typeof speech | typeof recognizer>([
  ["OpenBotSpeech", speech],
  ["ExpoSpeechRecognition", recognizer],
]);
const subscription = { remove: () => {} };
const keychain = new Map([["openbot.mobile.groq-key.v1", "test-key"]]);

mock.module("expo", () => ({
  requireOptionalNativeModule: (name: string) => nativeModules.get(name) ?? null,
  CodedError: class extends Error {},
}));
mock.module("expo/fetch", () => ({
  fetch: (url: string, init: RequestInit) => fetch(url.replace(GROQ_API, address), init),
}));
mock.module("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
mock.module("expo-device", () => ({}));
mock.module("expo-file-system", () => ({ File: PhoneFile, Directory: class {}, Paths: { cache: "", document: "" } }));
mock.module("expo-secure-store", () => ({
  getItemAsync: async (key: string) => keychain.get(key) ?? "test-key",
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
mock.module("expo-keep-awake", () => ({
  activateKeepAwakeAsync: async () => {},
  deactivateKeepAwake: async () => {},
}));
mock.module("expo-router", () => ({ router: { push: () => {} } }));
mock.module("react-native", () => ({
  AppState: { currentState: "active", addEventListener: () => subscription },
  BackHandler: { addEventListener: () => subscription },
  Keyboard: { dismiss: () => {} },
  Linking: { openSettings: async () => {} },
  Platform: { OS: "ios", Version: "26.0", select: (options: { ios?: unknown }) => options.ios },
}));
mock.module("react-native-reanimated", () => {
  const shared = { get: () => 0, set: () => {} };
  return {
    Easing: { bezier: () => (value: number) => value },
    ReduceMotion: { System: "system" },
    useSharedValue: () => shared,
    withTiming: (value: number) => value,
  };
});
const noHaptics = async () => {};
mock.module(join(mobile, "shared/lib/haptics.ts"), () => ({
  haptics: { impact: noHaptics, selection: noHaptics, notification: noHaptics },
}));
const { textFor }: { textFor: (locale: string, numbers: string) => { t: (key: string) => string } } = await import(
  join(mobile, "shared/lib/text-value.ts")
);
const english = textFor("en", "en");
mock.module(join(mobile, "shared/lib/text.ts"), () => ({ currentText: () => english, useText: () => english }));
mock.module(join(mobile, "features/analytics/mobile-analytics.ts"), () => ({ mobileAnalytics: { track: () => {} } }));
const {
  presentFailureSheet,
}: {
  presentFailureSheet: (sheet: {
    title: string;
    message?: string | undefined;
    buttons?: SheetButton[] | undefined;
  }) => void;
} = await import(join(mobile, "shared/lib/state-feedback.ts"));
mock.module(join(mobile, "features/analytics/failure-reports.ts"), () => ({
  reportMobileNotification: () => {},
  showFailureAlert: (_error: unknown, _operation: string, title: string, message?: string, buttons?: SheetButton[]) =>
    presentFailureSheet({ title, message, buttons }),
}));

const {
  useStateLayer,
  closeStateSheet,
}: {
  useStateLayer: { getState: () => { sheets: StateSheet[] } };
  closeStateSheet: (id: number) => void;
} = await import(join(mobile, "shared/components/states/state-layer-store.ts"));
const {
  useVoiceSettings,
}: { useVoiceSettings: { setState: (state: { recognition: string; hasGroqKey: boolean }) => void } } = await import(
  join(mobile, "features/voice/model/voice-settings.ts")
);
const {
  useVoiceServer,
}: {
  useVoiceServer: {
    setState: (state: { server: { address: string; routes: VoiceServerRoutes }; hasApiKey: boolean }) => void;
  };
} = await import(join(mobile, "features/voice/model/voice-server.ts"));
const {
  useComposerDictation,
}: {
  useComposerDictation: (options: {
    enabled: boolean;
    focused: boolean;
    readDraft: () => string;
    onDraft: (text: string) => void;
  }) => ComposerDictation;
} = await import(join(mobile, "features/chat/components/use-composer-dictation.ts"));
const {
  useVoiceDictation,
}: {
  useVoiceDictation: (options: { enabled: boolean; onDraft: (text: string) => void }) => VoiceDictation;
} = await import(join(mobile, "features/chat/components/use-voice-dictation.ts"));

let draft = "";
const readDraft = () => draft;
const onDraft = (text: string) => {
  draft = text;
};

function current<T>(value: T | null): T {
  assert.ok(value, "The screen did not render.");
  return value;
}

function openChat() {
  let dictation: ComposerDictation | null = null;
  const screen = createDictationScreen(() => {
    dictation = useComposerDictation({ enabled: true, focused: true, readDraft, onDraft });
  });
  return { dictation: () => current<ComposerDictation>(dictation), close: screen.unmount };
}

async function until(test: () => boolean, what: string): Promise<void> {
  const limit = performance.now() + 5_000;
  while (!test()) {
    if (performance.now() > limit) throw new Error(`Timed out: ${what}.`);
    await new Promise<void>((done) => setImmediate(done));
  }
}

const checks: { name: string; passed: boolean; detail?: unknown }[] = [];
function check(name: string, passed: boolean, detail?: unknown): void {
  checks.push(detail === undefined ? { name, passed } : { name, passed, detail });
  logger.info(`${passed ? "Passed" : "Failed"}: ${name}.`);
}

const sheets = () => useStateLayer.getState().sheets;
const labels = () => sheets()[0]?.actions.map((action) => action.label) ?? [];
const offersRetry = () => labels().join() === "Try again,Close";
function press(label: string): void {
  const sheet = sheets()[0];
  const action = sheet?.actions.find((item) => item.label === label);
  if (!sheet || !action) return;
  closeStateSheet(sheet.id);
  action.onPress?.();
}

async function speak(chat: ReturnType<typeof openChat>, words: string): Promise<void> {
  await until(() => chat.dictation().phase === "idle", "the dictation is ready");
  chat.dictation().start();
  await until(() => chat.dictation().phase === "listening", "the microphone opens");
  emit("onCaptureAudio", { pcm: Buffer.from(words.padEnd(3_200, ".")).toString("base64") });
}

async function record(chat: ReturnType<typeof openChat>, words: string): Promise<void> {
  await speak(chat, words);
  await chat.dictation().finish();
  await until(() => chat.dictation().phase === "idle", "the dictation ends");
}

async function retry(chat: ReturnType<typeof openChat>): Promise<void> {
  const sent = recordings.length;
  press("Try again");
  await until(() => recordings.length > sent, "the recording is sent again");
  await until(() => chat.dictation().phase === "idle", "the new attempt ends");
}

function useEngine(recognition: "voice-server" | "groq"): void {
  useVoiceSettings.setState({ recognition, hasGroqKey: true });
  useVoiceServer.setState({
    server: {
      address,
      routes: { dictation: true, transcriptionModel: "whisper-1", speech: false, speechModel: null, voice: null },
    },
    hasApiKey: true,
  });
}

async function checkFailure(engine: "voice-server" | "groq", name: string, failure: Answer): Promise<void> {
  useEngine(engine);
  const chat = openChat();
  draft = "Typed text";
  const first = recordings.length;
  answers.length = 0;
  answers.push(failure);
  await record(chat, `${engine} ${name}`);
  check(`${engine}: the recording reaches the server before ${name}`, recordings.length === first + 1);
  check(`${engine}: ${name} offers Try again and keeps the draft`, offersRetry() && draft === "Typed text", labels());
  if (offersRetry()) {
    draft = "Typed text, changed";
    answers.push({ status: 200, text: "spoken words" });
    await retry(chat);
    check(
      `${engine}: Try again after ${name} sends the same audio and adds the words to the current draft`,
      recordings.length === first + 2 &&
        recordings[first] === recordings[first + 1] &&
        draft === "Typed text, changed spoken words" &&
        sheets().length === 0,
      draft,
    );
  }
  press("Close");
  chat.close();
}

try {
  for (const engine of ["voice-server", "groq"] as const) {
    await checkFailure(engine, "a server error", { status: 500 });
    await checkFailure(engine, "a refused key", { status: 401 });
    await checkFailure(engine, "a dropped connection", "drop");
  }
  await checkFailure("groq", "an answer that never ends", "stall");

  useEngine("voice-server");
  const chat = openChat();
  draft = "";
  answers.push({ status: 500 });
  await record(chat, "fails two times");
  answers.push({ status: 500 });
  if (offersRetry()) await retry(chat);
  check("A second failure offers Try again once more", offersRetry(), labels());
  answers.length = 0;
  answers.push({ status: 200, text: "third time" });
  if (offersRetry()) await retry(chat);
  check("The third attempt adds the words once", draft === "third time", draft);

  answers.length = 0;
  answers.push({ status: 500 });
  draft = "";
  await record(chat, "closed recording");
  const beforeClose = recordings.length;
  press("Close");
  check("Close sends nothing and leaves the draft", recordings.length === beforeClose && draft === "");
  answers.push({ status: 200, text: "new words" });
  await record(chat, "new recording");
  check(
    "A new recording after Close sends only its own audio",
    recordings.length === beforeClose + 1 &&
      recordings.at(-1) !== recordings[beforeClose - 1] &&
      draft === "new words" &&
      sheets().length === 0,
    draft,
  );

  answers.push({ status: 500 });
  draft = "";
  await record(chat, "no words");
  answers.length = 0;
  answers.push({ status: 200, text: "" });
  if (offersRetry()) await retry(chat);
  check(
    "A retry with no words says so",
    sheets()[0]?.message === "No words were recognized. Try again." && draft === "",
    sheets()[0]?.message,
  );
  press("Close");

  draft = "";
  answers.length = 0;
  answers.push({ status: 500 });
  await speak(chat, "send that fails");
  const failedSend = await chat.dictation().finishDraft();
  await until(() => chat.dictation().phase === "idle", "the send ends");
  check("A send with a failed dictation sends nothing", failedSend === null && offersRetry(), failedSend);
  if (offersRetry()) {
    hold = Promise.withResolvers<void>();
    answers.push({ status: 200, text: "sent words" });
    const sent = recordings.length;
    press("Try again");
    await until(() => recordings.length > sent && chat.dictation().busy, "the retry shows as busy");
    const sending = chat.dictation().finishDraft();
    hold.resolve();
    hold = undefined;
    check("Send during a retry waits for the words", (await sending) === "sent words", draft);
    await until(() => chat.dictation().phase === "idle", "the retry ends");
  }
  press("Close");

  draft = "";
  answers.length = 0;
  answers.push({ status: 500 });
  await record(chat, "left chat");
  chat.close();
  if (offersRetry()) {
    answers.push({ status: 200, text: "kept words" });
    press("Try again");
    await until(() => draft !== "", "the words reach the draft");
  }
  check("Try again after the user left the chat adds the words to its draft", draft === "kept words", draft);
  press("Close");

  answers.length = 0;
  answers.push({ status: 500 });
  let call: VoiceDictation | null = null;
  const callScreen = createDictationScreen(() => {
    call = useVoiceDictation({ enabled: true, onDraft });
  });
  const voice = () => current<VoiceDictation>(call);
  voice().start("");
  await until(() => voice().phase === "listening", "the call listens");
  emit("onCaptureAudio", { pcm: Buffer.from("call".padEnd(3_200, ".")).toString("base64") });
  await voice().finish();
  check("A voice conversation keeps its notice with only Close", labels().join() === "Close", labels());
  press("Close");
  callScreen.unmount();
} finally {
  server.closeAllConnections();
  server.close();
}

const passed = checks.every((item) => item.passed);
await mkdir(out, { recursive: true });
await writeFile(join(out, "report.json"), `${JSON.stringify({ passed, checks }, null, 2)}\n`);
logger.info(`${checks.filter((item) => item.passed).length} of ${checks.length} checks passed.`);
process.exit(passed ? 0 : 1);
