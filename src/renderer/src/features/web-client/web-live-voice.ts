import { type AgentEvent, type CodexLiveModel, isCodexLiveModel, type TeamRealtimeEvent } from "@openbot/contracts/ipc";
import { runTeamEffect } from "@openbot/team-client";
import {
  askGeminiLiveVoice,
  startGeminiLiveVoice,
  startLiveVoice,
  stopGeminiLiveVoice,
  stopLiveVoice,
  type TeamApiRequest,
} from "@openbot/team-client/team-api-requests";
import { Effect } from "effect";
import { createSignal } from "solid-js";
import type { CodexLivePort } from "../conversation/stores/codex-live-conversation-store";
import type { GeminiLivePort } from "../conversation/stores/gemini-live-conversation-store";

function storedPreference<Value extends string | boolean>(
  storageKey: string,
  decode: (stored: string | null) => Value,
) {
  let unsavedPreference: { readonly value: Value } | undefined;

  function read(): Value {
    if (unsavedPreference !== undefined) return unsavedPreference.value;
    try {
      return decode(window.localStorage.getItem(storageKey));
    } catch {
      return decode(null);
    }
  }

  const [preference, setPreference] = createSignal<{ readonly value: Value }>({ value: read() });

  function readStorageIntoSignal(event: StorageEvent): void {
    if (event.key !== null && event.key !== storageKey) return;
    setPreference({ value: read() });
  }

  if (typeof window !== "undefined") {
    window.addEventListener("storage", readStorageIntoSignal);
    import.meta.hot?.dispose(() => {
      window.removeEventListener("storage", readStorageIntoSignal);
    });
  }

  function set(value: Value): void {
    try {
      window.localStorage.setItem(storageKey, String(value));
      unsavedPreference = undefined;
    } catch {
      unsavedPreference = { value };
    }
    setPreference({ value });
  }

  return { value: () => preference().value, set };
}

const isStoredTrue = (stored: string | null) => stored === "true";
const codexLive = storedPreference("openbot:web-live-voice", isStoredTrue);
const geminiLive = storedPreference("openbot:web-gemini-live-voice", isStoredTrue);
const codexLiveModel = storedPreference<CodexLiveModel | "automatic">("openbot:web-live-voice-model", (stored) =>
  isCodexLiveModel(stored) ? stored : "automatic",
);

export function webLiveModel(): CodexLiveModel | null {
  const model = codexLiveModel.value();
  return isCodexLiveModel(model) ? model : null;
}

export function setWebLiveModel(model: CodexLiveModel | null): void {
  codexLiveModel.set(model ?? "automatic");
}

export function useWebLiveVoice(): () => boolean {
  return codexLive.value;
}

export function setWebLiveVoice(enabled: boolean): void {
  codexLive.set(enabled);
  if (enabled) geminiLive.set(false);
}

export function useWebGeminiLive(): () => boolean {
  return geminiLive.value;
}

export function setWebGeminiLive(enabled: boolean): void {
  geminiLive.set(enabled);
  if (enabled) codexLive.set(false);
}

export function webLiveVoicePort(
  request: () => TeamApiRequest,
  onHostEvent: (listener: (event: AgentEvent | TeamRealtimeEvent) => void) => () => void,
  liveModel: () => CodexLiveModel | null,
): CodexLivePort {
  return {
    startLive: (input) => {
      const model = liveModel();
      return runTeamEffect(
        startLiveVoice(request(), { agentId: input.agentId, sdp: input.sdp, ...(model ? { model } : {}) }).pipe(
          Effect.mapError((error) => error.cause),
        ),
      );
    },
    stopLive: (input) =>
      runTeamEffect(stopLiveVoice(request(), input.sessionId).pipe(Effect.mapError((error) => error.cause))),
    onLiveEvent: (listener) =>
      onHostEvent((event) => {
        if (event.type !== "live-voice") return;
        listener(
          event.kind === "transcript"
            ? { type: "transcript", sessionId: event.sessionId, role: event.role, text: event.text, final: event.final }
            : { type: "ended", sessionId: event.sessionId, error: event.error },
        );
      }),
  };
}

export function webGeminiLivePort(
  request: () => TeamApiRequest,
  onHostEvent: (listener: (event: AgentEvent | TeamRealtimeEvent) => void) => () => void,
): GeminiLivePort {
  return {
    startGeminiLive: (input) =>
      runTeamEffect(startGeminiLiveVoice(request(), input.agentId).pipe(Effect.mapError((error) => error.cause))),
    askGeminiLive: (input) =>
      runTeamEffect(askGeminiLiveVoice(request(), input).pipe(Effect.mapError((error) => error.cause))),
    stopGeminiLive: (input) =>
      runTeamEffect(stopGeminiLiveVoice(request(), input.sessionId).pipe(Effect.mapError((error) => error.cause))),
    onGeminiLiveEvent: (listener) =>
      onHostEvent((event) => {
        if (event.type !== "gemini-live-voice") return;
        listener(
          event.kind === "answer"
            ? {
                type: "answer",
                sessionId: event.sessionId,
                callId: event.callId,
                success: event.success,
                text: event.text,
              }
            : { type: "ended", sessionId: event.sessionId, error: event.error },
        );
      }),
  };
}
