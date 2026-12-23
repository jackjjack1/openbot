import { logEntry, serveFakeAcpAgent } from "../acp-agent";

const BUILT_IN_MODEL = "opencode/big-pickle";
const CUSTOM_MODEL = "cc/claude-sonnet-5-5";
const refusals = Number(process.env.FAKE_OPENCODE_MODEL_REFUSALS ?? "0");
const refusalMs = Number(process.env.FAKE_OPENCODE_REFUSAL_MS ?? "0");

const configOptions = (currentValue: string, values: readonly string[]) => [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue,
    options: values.map((value) => ({ value, name: value })),
  },
];

let opened = 0;
let refused = 0;
serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [] }),
  "session/new": (request, peer) => {
    opened += 1;
    peer.reply(request, {
      sessionId: `s-${process.pid}-${opened}`,
      configOptions: configOptions(BUILT_IN_MODEL, [BUILT_IN_MODEL]),
    });
  },
  "session/set_config_option": (request, peer) => {
    const { value = "" } = request.params;
    if (value === CUSTOM_MODEL && (refusals < 0 || refused < refusals)) {
      refused += 1;
      logEntry({ event: "model-refused", value });
      setTimeout(
        () =>
          peer.fail(request, {
            code: -32602,
            message: `Invalid params: model not found: ${value}`,
            data: { providerId: "cc", modelId: value },
          }),
        refusalMs,
      );
      return;
    }
    logEntry({ event: "model-set", value });
    peer.reply(request, { configOptions: configOptions(value, [BUILT_IN_MODEL, CUSTOM_MODEL]) });
  },
  "session/prompt": (request, peer) => {
    logEntry({ event: "prompt" });
    peer.reply(request, { stopReason: "end_turn" });
  },
});
