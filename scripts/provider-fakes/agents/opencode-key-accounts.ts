import { logEntry, serveFakeAcpAgent } from "../acp-agent";

if (process.argv.includes("--version")) {
  process.stdout.write("1.19.3\n");
  process.exit(0);
}

const MODEL = "opencode-go/glm-5.3";
const config: { provider?: Record<string, { options?: { apiKey?: string } } | undefined> } = process.env
  .OPENCODE_CONFIG_CONTENT
  ? JSON.parse(process.env.OPENCODE_CONFIG_CONTENT)
  : {};
const configKey = config.provider?.["opencode-go"]?.options?.apiKey ?? null;
logEntry({
  argv: process.argv.slice(2),
  configKey,
  envKey: process.env.OPENCODE_API_KEY ?? null,
  accountVariable: process.env.OPENBOT_OPENCODE_GO_KEY ?? null,
});

const setup = (sessionId: string | undefined) => ({
  sessionId,
  models: { availableModels: [{ modelId: MODEL, name: "GLM 5.3" }], currentModelId: MODEL },
});
let count = 0;
serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [] }),
  "session/new": (request, peer) => {
    count += 1;
    peer.reply(request, setup(`s-${process.pid}-${count}`));
  },
  "session/load": (request, peer) => peer.reply(request, setup(request.params.sessionId)),
  "session/prompt": (request, peer) => {
    peer.say(request.params.sessionId, "ok");
    peer.reply(request, { stopReason: "end_turn" });
  },
});
