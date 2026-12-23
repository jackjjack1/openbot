import type {
  AgentModelListing,
  AgentProviderId,
  AgentProviderStatus,
  AgentStatus,
  ClientAgentModelOption,
  CustomProviderHarness,
  CustomProviderSummary,
  ProviderRuntimeStatus,
} from "@openbot/contracts/ipc";
import {
  agentProviderName,
  CUSTOM_AGENT_DEFAULT_MODEL,
  DEFAULT_CUSTOM_PROVIDER_HARNESS,
  isAgentProvider,
  isFreeOpencodeModel,
  isFreeOpencodeModelName,
  isKnownAgentProvider,
} from "@openbot/contracts/ipc";
import type { AppTextKey, AppTranslate } from "@openbot/i18n";
import { currentText } from "../text";

const EFFORT_LABELS: Partial<Record<string, AppTextKey>> = {
  none: "provider.effort.none",
  minimal: "provider.effort.minimal",
  low: "provider.effort.low",
  medium: "provider.effort.medium",
  high: "provider.effort.high",
  xhigh: "provider.effort.xhigh",
  max: "provider.effort.max",
  ultra: "provider.effort.ultra",
  persistent: "provider.effort.persistent",
};

export interface PickerModel {
  id: string;
  provider: AgentProviderId;
  name: string;
  service: string;
  free: boolean;
  variants: { id: string; name: string }[];
  listing?: AgentModelListing;
}

export interface PickerModelGroup {
  name: string;
  models: PickerModel[];
}

const SERVICE_NAMES = new Map([
  ["ai", "AI"],
  ["chatgpt", "ChatGPT"],
  ["cn", "CN"],
  ["gemini", "Gemini"],
  ["github", "GitHub"],
  ["github-copilot", agentProviderName("copilot")],
  ["huggingface", "Hugging Face"],
  ["minimax", "MiniMax"],
  ["moonshotai", "Moonshot AI"],
  ["nvidia", "NVIDIA"],
  ["openai", "OpenAI"],
  ["opencode", "OpenCode"],
  ["xai", "xAI"],
  ["zai", "Z.ai"],
]);

function providerLabel(id: string): string {
  const key = id.toLowerCase();
  if (isAgentProvider(key)) return agentProviderName(key);
  const title = SERVICE_NAMES.get(key);
  if (title) return title;
  const words = id.split(/[-_\s]+/);
  if (words.at(-1) === "") words.pop();
  return words
    .map((word) => SERVICE_NAMES.get(word.toLowerCase()) ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function modelGroupName(model: PickerModel) {
  const { service, provider } = model;
  if (provider !== "acp" || !service.includes("/")) return service;
  const path = service.split("/");
  const label = providerLabel(path.pop() ?? "");
  return `${path.join("/")} · ${label}`;
}

function modelDisplayParts(model: ClientAgentModelOption) {
  const parts = splitServiceName(model.provider, model.name);
  if (model.provider !== "acp") return parts;
  const route = model.id.split("/", 3);
  const provider = route.length === 3 ? route[1] : undefined;
  const nameParts = parts.name.split("/");
  if (nameParts.length > 1 && (!provider || provider === nameParts[0])) nameParts.shift();
  return {
    service: provider ? [parts.service, provider].join("/") : parts.service,
    name: nameParts.join("/"),
  };
}

function openRouterLab(id: string): string {
  return id.split("/", 1)[0] ?? "";
}

function openRouterLabNames(options: readonly ClientAgentModelOption[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const model of options) {
    if (model.provider !== "openrouter") continue;
    const separator = model.name.indexOf(": ");
    const lab = openRouterLab(model.id);
    if (separator > 0 && !names.has(lab)) names.set(lab, model.name.slice(0, separator));
  }
  return names;
}

export function splitServiceName(provider: string, fullName: string): { service: string; name: string } {
  const separator = provider === "opencode" || provider === "acp" ? fullName.indexOf("/") : -1;
  return separator < 0
    ? { service: "", name: fullName }
    : { service: fullName.slice(0, separator), name: fullName.slice(separator + 1) };
}

function modelTier(model: PickerModel): 0 | 1 {
  return model.free ? 0 : 1;
}

export function pickerModels(
  options: ClientAgentModelOption[],
  endpoints: readonly CustomProviderSummary[] = [],
): PickerModel[] {
  const { t } = currentText();
  const byId = new Map(options.map((model) => [model.id, model]));
  const variants = new Map<string, { id: string; name: string }[]>();
  const variantIds = new Set<string>();
  for (const model of options) {
    if (model.provider !== "opencode") continue;
    const match = /^(.*)\/(none|minimal|low|medium|high|xhigh|max|ultra)$/.exec(model.id);
    const [, baseId, effort] = match ?? [];
    const base = baseId === undefined ? undefined : byId.get(baseId);
    if (!base || effort === undefined || model.name !== `${base.name} (${effort})`) continue;
    const label = EFFORT_LABELS[effort];
    const name = label ? t(label) : effort.charAt(0).toUpperCase() + effort.slice(1);
    variants.set(base.id, [...(variants.get(base.id) ?? []), { id: model.id, name }]);
    variantIds.add(model.id);
  }
  const labNames = openRouterLabNames(options);
  const piEndpointNames = new Map(
    endpoints
      .filter((endpoint) => (endpoint.harness ?? DEFAULT_CUSTOM_PROVIDER_HARNESS) === "pi")
      .map((endpoint) => [endpoint.id, endpoint.name]),
  );
  return options
    .filter((model) => !variantIds.has(model.id))
    .flatMap((model) => {
      if (!isKnownAgentProvider(model.provider)) return [];
      if (
        model.provider === "acp" &&
        model.id.endsWith(`/${CUSTOM_AGENT_DEFAULT_MODEL}`) &&
        !model.name.includes("/")
      ) {
        return {
          id: model.id,
          provider: model.provider,
          name: t("app.modelVariant.default"),
          service: model.name,
          free: false,
          variants: [],
        };
      }
      let { service, name } = modelDisplayParts(model);
      let piEndpointModel = false;
      if (model.provider === "pi") {
        const separator = model.id.indexOf("/");
        const endpoint = separator > 0 ? piEndpointNames.get(model.id.slice(0, separator)) : undefined;
        if (endpoint) {
          service = endpoint;
          piEndpointModel = true;
        } else if (separator > 0) {
          service = providerLabel(model.id.slice(0, separator));
        }
      }
      if (model.provider === "openrouter") {
        const lab = openRouterLab(model.id);
        service = labNames.get(lab) ?? providerLabel(lab);
        if (name.startsWith(`${service}: `)) name = name.slice(service.length + 2);
      }
      if (model.provider === "hermes") {
        const provider = name.indexOf(" · ");
        if (provider > 0) {
          service = name.slice(0, provider);
          name = name.slice(provider + 3);
        }
      }
      const firstCharacter = name.search(/[^\s:–—-]/);
      name = firstCharacter < 0 ? model.id : name.slice(firstCharacter);
      return {
        id: model.id,
        provider: model.provider,
        name,
        service,
        free:
          (model.provider === "opencode" && isFreeOpencodeModel(model.id, name)) ||
          (model.provider === "openrouter" && model.id.endsWith(":free")) ||
          (piEndpointModel && isFreeOpencodeModelName(name)),
        variants: variants.has(model.id)
          ? [{ id: model.id, name: t("app.modelVariant.default") }, ...(variants.get(model.id) ?? [])]
          : [],
        ...(model.listing ? { listing: model.listing } : {}),
      };
    });
}

export function groupPickerModels(models: PickerModel[], search: string): PickerModelGroup[] {
  const query = search.trim().toLowerCase();
  const groups = new Map<string, PickerModelGroup>();
  const tiers = new Map<string, number>();
  for (const model of models) {
    if (!`${model.service} ${model.name}`.toLowerCase().includes(query)) continue;
    const group = groups.get(model.service);
    if (group) group.models.push(model);
    else groups.set(model.service, { name: modelGroupName(model), models: [model] });
    tiers.set(model.service, Math.min(tiers.get(model.service) ?? modelTier(model), modelTier(model)));
  }
  for (const group of groups.values()) group.models.sort((left, right) => modelTier(left) - modelTier(right));
  return [...groups.entries()]
    .sort(([left], [right]) => (tiers.get(left) ?? 0) - (tiers.get(right) ?? 0))
    .map(([, group]) => group);
}

export function customProviderIds(
  providers: readonly CustomProviderSummary[],
): ReadonlyMap<string, CustomProviderHarness> {
  return new Map(providers.map((provider) => [provider.id, provider.harness ?? DEFAULT_CUSTOM_PROVIDER_HARNESS]));
}

export function isCustomEndpointModel(
  provider: ClientAgentModelOption["provider"],
  modelId: string | null | undefined,
  customIds: ReadonlyMap<string, CustomProviderHarness>,
): boolean {
  const separator = modelId?.indexOf("/") ?? -1;
  return Boolean(modelId) && separator > 0 && customIds.get(modelId?.slice(0, separator) ?? "") === provider;
}

export function isCustomModel(
  model: ClientAgentModelOption,
  customIds: ReadonlyMap<string, CustomProviderHarness>,
): boolean {
  return model.provider === "acp" || isCustomEndpointModel(model.provider, model.id, customIds);
}

export function providerAvailability(
  status: AgentStatus,
  models: readonly ClientAgentModelOption[],
  provider: AgentProviderId,
  t: AppTranslate,
): AgentProviderStatus {
  const explicit = status.providers?.find((item) => item.id === provider);
  if (explicit) return explicit;
  if (status.phase === "starting" || status.phase === "restarting") {
    return { id: provider, state: "checking", version: null, message: null };
  }
  const available = models.some((model) => model.provider === provider);
  return {
    id: provider,
    state: available ? "available" : "error",
    version: null,
    message: available ? null : t("provider.picker.unavailable", { name: agentProviderName(provider) }),
  };
}

export function providerTurnedOff(status: AgentStatus, provider: AgentProviderId): boolean {
  return status.providers?.some((item) => item.id === provider && item.off) ?? false;
}

export function providerUsable(status: AgentProviderStatus, runtime?: ProviderRuntimeStatus): boolean {
  return (
    status.state === "available" ||
    status.state === "checking" ||
    status.connectionState === "connecting" ||
    runtime?.phase === "downloading" ||
    runtime?.phase === "finishing"
  );
}

export function providerOffersModels(
  status: AgentStatus,
  models: readonly ClientAgentModelOption[],
  provider: AgentProviderId,
  runtime?: ProviderRuntimeStatus,
): boolean {
  return (
    !providerTurnedOff(status, provider) &&
    providerUsable(providerAvailability(status, models, provider, currentText().t), runtime)
  );
}
