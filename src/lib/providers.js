import { hostOf } from "./domain.js";

/** Pseudo base URL that selects Chrome's on-device model instead of a network API. */
export const DEVICE_BASE_URL = "device://gemini-nano";

export function isDeviceBaseUrl(baseUrl) {
  return String(baseUrl ?? "")
    .trim()
    .toLowerCase()
    .startsWith("device:");
}

/**
 * Known OpenAI-compatible providers. `model` is the default used when the user
 * leaves the model field empty — always the cheapest / free tier available.
 * `models` feeds the suggestions dropdown in the settings page (default first).
 *
 * `body` holds provider-specific parameters merged into the request:
 * GLM's Flash models default to dynamic thinking, which eats the token budget
 * and delays the answer, so it is turned off for tab classification.
 */
export const PROVIDERS = [
  {
    id: "zhipu",
    label: "智谱 BigModel",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4.7-flash",
    free: true,
    hostPattern: /(^|\.)bigmodel\.cn$/i,
    body: { thinking: { type: "disabled" } },
    models: ["glm-4.7-flash", "glm-4.7", "glm-4.7-flashx", "glm-4.6", "glm-4.5-air"],
  },
  {
    id: "zai",
    label: "Z.AI 国际版",
    baseUrl: "https://api.z.ai/api/paas/v4",
    model: "glm-4.7-flash",
    free: true,
    hostPattern: /(^|\.)z\.ai$/i,
    body: { thinking: { type: "disabled" } },
    models: ["glm-4.7-flash", "glm-4.7", "glm-4.7-flashx", "glm-4.6", "glm-4.5-air"],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    free: false,
    hostPattern: /(^|\.)deepseek\.com$/i,
    models: ["deepseek-chat", "deepseek-reasoner"],
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    free: false,
    hostPattern: /(^|\.)openai\.com$/i,
    models: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"],
  },
  {
    // The local option, where "本地 Ollama" used to be: free, offline, no key.
    id: "device",
    label: "设备端 Gemini Nano",
    baseUrl: DEVICE_BASE_URL,
    model: "gemini-nano",
    free: true,
    local: true,
    models: ["gemini-nano"],
  },
];

export function detectProvider(baseUrl) {
  if (isDeviceBaseUrl(baseUrl)) return PROVIDERS.find((provider) => provider.id === "device") ?? null;
  const host = hostOf(baseUrl);
  if (!host) return null;
  return PROVIDERS.find((provider) => provider.hostPattern?.test(host)) ?? null;
}

/** Explicit model wins; otherwise fall back to the provider's free default. */
export function resolveModel(baseUrl, explicitModel) {
  const explicit = String(explicitModel ?? "").trim();
  if (explicit) return explicit;
  return detectProvider(baseUrl)?.model ?? "";
}

/** True when the model layer can actually run: enabled, and either on-device or keyed. */
export function llmConfigured(llm) {
  if (!llm?.enabled) return false;
  if (isDeviceBaseUrl(llm.baseUrl)) return true;
  return Boolean(llm.apiKey);
}

export function describeModel(baseUrl, explicitModel) {
  const provider = detectProvider(baseUrl);
  const explicit = String(explicitModel ?? "").trim();
  const model = explicit || provider?.model || "";
  return {
    model,
    provider: provider?.label ?? null,
    free: Boolean(provider?.free),
    local: Boolean(provider?.local),
    isDefault: Boolean(provider?.model) && model === provider.model,
  };
}
