import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  AGENT_PROVIDERS,
  agentProviderDescriptor,
  isAgentProvider,
  isFreeModelId,
  isKeyOnlyProvider,
  KEY_ONLY_PROVIDERS,
} from "@openbot/contracts/agent-providers";
import { translateFor } from "@openbot/i18n";
import { Effect } from "effect";
import { startingModel } from "../src/backend/agent/model-choice";
import { createPiKeyExtension } from "../src/backend/pi-key-providers";

const checks: string[] = [];
const check = (name: string, ok: boolean) => {
  assert.ok(ok, name);
  checks.push(name);
};

check(
  "OpenRouter, Groq, NVIDIA NIM, Hugging Face and AIHubMix are known providers",
  isAgentProvider("openrouter") &&
    isAgentProvider("groq") &&
    isAgentProvider("nvidia") &&
    isAgentProvider("huggingface") &&
    isAgentProvider("aihubmix"),
);
check(
  "OpenRouter, Groq, NVIDIA NIM, Hugging Face and AIHubMix are key-only providers",
  isKeyOnlyProvider("openrouter") &&
    isKeyOnlyProvider("groq") &&
    isKeyOnlyProvider("nvidia") &&
    isKeyOnlyProvider("huggingface") &&
    isKeyOnlyProvider("aihubmix"),
);
check(
  "the provider list and key-only list include the new providers",
  AGENT_PROVIDERS.includes("groq") &&
    AGENT_PROVIDERS.includes("nvidia") &&
    AGENT_PROVIDERS.includes("huggingface") &&
    AGENT_PROVIDERS.includes("aihubmix") &&
    KEY_ONLY_PROVIDERS.includes("groq") &&
    KEY_ONLY_PROVIDERS.includes("nvidia") &&
    KEY_ONLY_PROVIDERS.includes("huggingface") &&
    KEY_ONLY_PROVIDERS.includes("aihubmix"),
);
check(
  "NVIDIA NIM, Hugging Face and AIHubMix have labels and key sign-in messages",
  agentProviderDescriptor("groq").displayName === "Groq" &&
    agentProviderDescriptor("nvidia").displayName === "NVIDIA NIM" &&
    agentProviderDescriptor("huggingface").displayName === "Hugging Face" &&
    agentProviderDescriptor("aihubmix").displayName === "AIHubMix" &&
    agentProviderDescriptor("groq").signInMessage.includes("Groq API key") &&
    agentProviderDescriptor("nvidia").signInMessage.includes("NVIDIA API key") &&
    agentProviderDescriptor("huggingface").signInMessage.includes("Hugging Face token") &&
    agentProviderDescriptor("aihubmix").signInMessage.includes("AIHubMix API key"),
);
check(
  "the AIHubMix row says it is free and gives its daily limits",
  agentProviderDescriptor("aihubmix").onboardingDescription.includes("Free") &&
    agentProviderDescriptor("aihubmix").onboardingDescription.includes("5 requests/min") &&
    agentProviderDescriptor("aihubmix").onboardingDescription.includes("100/day") &&
    agentProviderDescriptor("aihubmix").onboardingDescription.includes("1M tokens/day"),
);
const en = translateFor("en");
const aihubmixKeyDialog = en("provider.aihubmixKey.description");
check(
  "the AIHubMix key dialog says the models are free and gives its daily limits",
  en("provider.aihubmixKey.title").includes("AIHubMix") &&
    aihubmixKeyDialog.includes("free Xiaomi MiMo") &&
    aihubmixKeyDialog.includes("5 requests per minute") &&
    aihubmixKeyDialog.includes("100 requests per day") &&
    aihubmixKeyDialog.includes("1 million tokens per day"),
);
check(
  "OpenRouter and AIHubMix default to free model ids only",
  agentProviderDescriptor("openrouter").defaultModel.endsWith(":free") &&
    agentProviderDescriptor("aihubmix").defaultModel.endsWith("-free"),
);
check(
  "free model ids need :free on OpenRouter and -free on AIHubMix",
  isFreeModelId("openrouter", "xiaomi/mimo-v2.6-pro:free") &&
    isFreeModelId("openrouter", "xiaomi/mimo-v2.6-flash:free") &&
    !isFreeModelId("openrouter", "xiaomi/mimo-v2.6-pro") &&
    !isFreeModelId("openrouter", "anthropic/claude-sonnet-5.5") &&
    isFreeModelId("aihubmix", "xiaomi-mimo-v2.6-pro-free") &&
    isFreeModelId("aihubmix", "xiaomi-mimo-v2.6-flash-free") &&
    !isFreeModelId("aihubmix", "xiaomi-mimo-v2.6-pro") &&
    !isFreeModelId("aihubmix", "coding-xiaomi-mimo-v2.6-pro") &&
    !isFreeModelId("openrouter", "xiaomi-mimo-v2.6-pro-free"),
);
const paidModel = {
  provider: "openrouter" as const,
  id: "anthropic/claude-sonnet-5.5",
  name: "Claude Sonnet 5.5",
  description: "",
  defaultReasoningEffort: "medium" as const,
  supportedReasoningEfforts: ["medium" as const],
};
const freeModel = {
  provider: "openrouter" as const,
  id: "xiaomi/mimo-v2.6-pro:free",
  name: "MiMo V2.6 Pro (free)",
  description: "",
  defaultReasoningEffort: "medium" as const,
  supportedReasoningEfforts: ["medium" as const],
};
check(
  "starting an OpenRouter agent picks the free Xiaomi id, not a paid model",
  startingModel("openrouter", [paidModel, freeModel], { provider: "openrouter", model: null })?.id ===
    "xiaomi/mimo-v2.6-pro:free" &&
    startingModel("openrouter", [paidModel], { provider: "openrouter", model: null }) === null,
);

const directory = mkdtempSync(join(tmpdir(), "openbot-free-providers-"));
try {
  for (const provider of ["openrouter", "groq", "nvidia", "huggingface", "aihubmix"] as const) {
    const secret = `test-secret-${provider}-123`;
    const extension = await Effect.runPromise(createPiKeyExtension(provider, secret, directory));
    try {
      const source = readFileSync(extension.path, "utf8");
      check(
        `${provider}: the Pi extension registers the provider`,
        source.includes(`pi.registerProvider("${provider}"`),
      );
      if (provider === "aihubmix") {
        check(
          "aihubmix: the extension uses the AIHubMix OpenAI-compatible endpoint",
          source.includes('baseUrl: "https://aihubmix.com/v1"') && source.includes('api: "openai-completions"'),
        );
        check(
          "aihubmix: the extension lists only the two free Xiaomi MiMo models at zero cost",
          source.includes('model("xiaomi-mimo-v2.6-pro-free"') &&
            source.includes('model("xiaomi-mimo-v2.6-flash-free"') &&
            source.includes("cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }") &&
            !source.includes('"xiaomi-mimo-v2.6-pro"') &&
            !source.includes('"xiaomi-mimo-v2.6-flash"') &&
            !source.includes('"coding-xiaomi-mimo-v2.6-pro"'),
        );
      }
      check(`${provider}: the extension source does not contain the key`, !source.includes(secret));
      check(
        `${provider}: the key file is kept beside the extension`,
        readFileSync(join(dirname(extension.path), "key"), "utf8") === secret,
      );
      check(
        `${provider}: the extension does not export the key in environment`,
        Object.keys(extension.environment).length === 0,
      );
      check(`${provider}: the extension reports the secret for redaction`, extension.secrets.includes(secret));
    } finally {
      await Effect.runPromise(extension.close());
    }
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}

console.log(JSON.stringify({ passed: true, checks: checks.length }));
