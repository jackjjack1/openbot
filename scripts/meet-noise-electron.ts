import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_PROVIDERS, DEFAULT_VOICE_MODEL_ID } from "@openbot/contracts/ipc";
import { decodeVoiceServerWav } from "@openbot/contracts/voice-server";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { app, BrowserWindow, utilityProcess, webContents } from "electron";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { BrowserHost } from "../src/backend/browser-host";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { VoiceApiKeyStore } from "../src/main/voice-api-key-store";
import { VoicePreferenceStore } from "../src/main/voice-preference-store";
import { VoiceTranscriptionService } from "../src/main/voice-transcription-service";

const root = dirname(fileURLToPath(import.meta.url));
const argument = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const output = argument("output");
const speechPath = argument("speech");
assert(output && speechPath);
const voiceRoot = resolve(".openbot-build/voice");
const waitMs = 45000;

const page = `<!doctype html><title>Meet</title><main>Getting ready...</main><iframe></iframe><script>
  const main = document.querySelector("main");
  let speakers;
  async function connect() {
    speakers = new AudioContext({ sampleRate: 48000 });
    const other = document.querySelector("iframe").contentWindow;
    const remote = new other.RTCPeerConnection();
    const local = new RTCPeerConnection();
    remote.onicecandidate = ({ candidate }) => candidate && local.addIceCandidate(candidate);
    local.onicecandidate = ({ candidate }) => candidate && remote.addIceCandidate(candidate);
    const room = new other.AudioContext().createMediaStreamDestination();
    for (const track of room.stream.getTracks()) remote.addTrack(track, room.stream);
    await remote.setLocalDescription();
    await local.setRemoteDescription(remote.localDescription);
    await local.setLocalDescription();
    await remote.setRemoteDescription(local.localDescription);
    main.innerHTML = '<button aria-label="Leave call">Leave</button>';
    main.querySelector("button").onclick = () => { main.textContent = "You left the meeting"; };
  }
  async function play(samples, rate) {
    await speakers.resume();
    const buffer = speakers.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    const source = speakers.createBufferSource();
    source.buffer = buffer;
    source.connect(speakers.destination);
    source.start();
    await new Promise((resolve) => { source.onended = resolve; });
  }
  addEventListener("load", () => {
    main.innerHTML = '<input placeholder="Enter your name"><button>Ask to join</button>';
    main.querySelector("button").onclick = () => { main.textContent = "Please wait"; void connect(); };
  });
</script>`;

const clicks = `Float32Array.from({ length: 14400 }, (_, i) => i % 2400 < 560 ? (Math.random() - 0.5) * 0.6 : 0)`;

async function waitFor(ready: () => boolean, what: string) {
  const deadline = performance.now() + waitMs;
  while (!ready()) {
    if (performance.now() > deadline) throw new Error(`Condition not reached: ${what}`);
    await new Promise((next) => setTimeout(next, 100));
  }
}

function keyStore(file: string) {
  return new VoiceApiKeyStore({
    path: join(root, file),
    cipher: { canPersist: () => false, encrypt: () => Buffer.alloc(0), decrypt: () => "" },
  });
}

function createVoice() {
  return new VoiceTranscriptionService({
    preferences: new VoicePreferenceStore(join(root, "dictation.json")),
    resourcesRoot: voiceRoot,
    modelDirectories: {
      "parakeet-tdt-0.6b-v3": join(voiceRoot, "model"),
      "parakeet-unified-en-0.6b": join(root, "unified"),
      "bark-3.0-plus": join(root, "bark"),
      "whisper-turbo": join(root, "whisper"),
      "cohere-transcribe-03-2026": join(root, "cohere"),
      "parakeet-ultra": join(root, "ultra"),
      "qwen3-asr-0.6b": join(root, "qwen"),
      "sense-voice-small": join(root, "sense"),
      "zipformer-thai": join(root, "zipformer"),
      "lomasub-open": join(root, "lomasub"),
    },
    apiKeys: { elevenlabs: keyStore("scribe.json"), groq: keyStore("groq.json") },
    spawnHost: () => {
      const worker = utilityProcess.fork(join(root, "transcribe.cjs"), [], { stdio: "ignore" });
      return {
        send: (request) => worker.postMessage(request),
        onResponse: (listener) => {
          worker.on("message", listener);
        },
        onExit: (listener) => {
          worker.once("exit", () => listener());
        },
        kill: () => {
          worker.kill();
        },
      };
    },
    openStreamSocket: () => {
      throw new Error("This check uses the local model only.");
    },
  });
}

async function checkNotices(speech: string) {
  const window = new BrowserWindow({ show: false, width: 1280, height: 800 });
  const browser = new BrowserHost(window, join(root, "downloads"), join(root, "tabs.json"), { tabLimit: () => 2 });
  const database = new OpenBotDatabase(root);
  const store = new AgentStore(root, join(root, "home"), database);
  const voice = createVoice();
  const texts: string[] = [];
  let loseText = false;
  const agents = new AgentService({
    store,
    mailbox: new MailboxStore(root, store.sharedRoot, database),
    browser,
    meet: {
      browser,
      transcribe: (pcm) =>
        voice.transcribe(pcm, DEFAULT_VOICE_MODEL_ID).pipe(
          Effect.map(({ text }) => {
            const heard = loseText ? "" : text;
            texts.push(heard);
            return heard;
          }),
        ),
      hasSpeech: voice.hasSpeech,
      models: {
        defaultModel: () => DEFAULT_VOICE_MODEL_ID,
        available: () => Effect.succeed({ available: [DEFAULT_VOICE_MODEL_ID], serverModelName: null }),
        save: () => Effect.void,
      },
    },
    preferredProvider: "codex",
    offProviders: [...AGENT_PROVIDERS],
    promptSuggestions: () => false,
    finishCheck: false,
  });
  try {
    await runCauseEffect(agents.initialize());
    const agent = await runCauseEffect(
      store.createAgent({ name: "Chief", description: "Take notes.", avatarSeed: "chief", avatarHue: 245 }),
    );
    let messages: string[] = [];
    agents.on("event", (event) => {
      if (event.type === "conversation" && event.snapshot.agentId === agent.id)
        messages = event.snapshot.messages.map(({ text }) => text);
    });
    const notices = () => messages.filter((text) => text === sourceText("status.agent.meetGap")).length;
    app.once("session-created", (session) =>
      session.protocol.handle("https", () => new Response(page, { headers: { "content-type": "text/html" } })),
    );
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "/meet https://meet.google.com/abc-defg-hij" }));
    await waitFor(() => messages.includes(sourceText("status.agent.meetJoined")), "joined");
    const call = webContents.getAllWebContents().find((item) => item.getURL().includes("/abc-defg-hij"));
    assert(call);
    const play = (samples: string, rate: number) => call.executeJavaScript(`play(${samples}, ${rate})`, true);
    for (let count = 1; count <= 3; count++) {
      await play(clicks, 48000);
      await waitFor(() => texts.length >= count, `noise ${count} read`);
    }
    const noiseTexts = [...texts];
    await play(speech, 16000);
    await waitFor(() => messages.some((text) => text && texts.slice(3).includes(text)), "spoken line");
    const noticesAfterNoise = notices();
    loseText = true;
    await play(speech, 16000);
    await waitFor(() => notices() > noticesAfterNoise, "notice for lost speech");
    await runCauseEffect(agents.sendMessage({ agentId: agent.id, text: "/meet leave" }));
    return {
      noiseTexts,
      noticesAfterNoise,
      spokenLine: texts.slice(3).find(Boolean),
      noticesAfterLostSpeech: notices() - noticesAfterNoise,
      passed: noiseTexts.every((text) => !text.trim()) && noticesAfterNoise === 0,
    };
  } finally {
    await Effect.runPromise(voice.shutdown());
  }
}

app.setPath("userData", join(root, "profile"));
void app
  .whenReady()
  .then(async () => {
    const audio = decodeVoiceServerWav(await readFile(speechPath));
    assert(audio && audio.sampleRate === 16000);
    const pcm = new Int16Array(audio.pcm.slice().buffer);
    const speech = `new Float32Array(${JSON.stringify(Array.from(pcm, (sample) => Number((sample / 32768).toFixed(4))))})`;
    const result = await checkNotices(speech);
    await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
    app.exit(result.passed ? 0 : 1);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    app.exit(1);
  });
