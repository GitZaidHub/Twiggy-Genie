export type LlmProviderId = "gemini" | "groq" | "openrouter" | "openai_compat";

export interface LlmProviderDescriptor {
  id: LlmProviderId;
  label: string;
  configured: boolean;
  defaultModel: string;
  models: string[];
  envKeyHint: string;
  inputCostPer1M: number;
  outputCostPer1M: number;
}

export interface LlmSelection {
  provider: LlmProviderId;
  model: string;
}

export interface OpenAiToolDef {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface OpenAiToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export type OpenAiChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: OpenAiToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

const SAFE_MODEL_ID_REGEX = /^[a-zA-Z0-9._:/-]{1,100}$/;

const GEMINI_DEFAULT_MODELS = ["gemini-helium", "gemini-2.5-flash"];
const GROQ_DEFAULT_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const OPENROUTER_DEFAULT_MODELS = [
  "meta-llama/llama-3.3-70b-instruct:free",
  "openai/gpt-4o-mini",
  "google/gemini-2.0-flash-001",
  "anthropic/claude-3.5-sonnet",
  "qwen/qwen-2.5-72b-instruct",
  "deepseek/deepseek-chat-v3-0324:free",
];

let groqModelsCache: { models: string[]; fetchedAt: number } | null = null;
const GROQ_MODELS_CACHE_MS = 5 * 60 * 1000;

export async function getGroqAvailableModels(): Promise<string[]> {
  const envDefault = process.env.GROQ_MODEL?.trim();
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return unique([envDefault ?? "", ...GROQ_DEFAULT_MODELS]);

  if (groqModelsCache && Date.now() - groqModelsCache.fetchedAt < GROQ_MODELS_CACHE_MS) {
    return unique([envDefault ?? "", ...groqModelsCache.models]);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return unique([envDefault ?? "", ...GROQ_DEFAULT_MODELS]);
    const json = (await res.json()) as { data?: Array<{ id?: string; active?: boolean }> };
    const filtered = (json.data ?? [])
      .filter((m) => typeof m.id === "string" && m.active !== false)
      .map((m) => m.id!)
      .filter(
        (id) =>
          !/whisper|tts|orpheus|guard|embed|rerank|safeguard|playai/i.test(id)
      )
      .sort((a, b) => {
        if (a === "openai/gpt-oss-120b") return -1;
        if (b === "openai/gpt-oss-120b") return 1;
        return a.localeCompare(b);
      });
    if (filtered.length > 0) {
      groqModelsCache = { models: filtered, fetchedAt: Date.now() };
      return unique([envDefault ?? "", ...filtered]);
    }
  } catch {
    // fallback to defaults below
  }
  return unique([envDefault ?? "", ...GROQ_DEFAULT_MODELS]);
}

function unique(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

function redactSecretLikeText(text: string): string {
  return text
    .replace(/\b(sk-[a-zA-Z0-9_-]{8,}|gsk_[a-zA-Z0-9_-]{8,}|AIza[a-zA-Z0-9_-]{8,})\b/g, "[REDACTED]");
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") {
    return true;
  }
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (/^10\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  return false;
}

function getSafeOpenAiCompatBaseUrl(): string | null {
  const raw = process.env.LLM_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (isPrivateHostname(parsed.hostname)) return null;
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function getLlmProviders(): LlmProviderDescriptor[] {
  const geminiDefault = process.env.GEMINI_MODEL?.trim() || "gemini-helium";
  const groqDefault = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
  const openRouterDefault =
    process.env.OPENROUTER_MODEL?.trim() || "meta-llama/llama-3.3-70b-instruct:free";
  const compatBaseUrl = getSafeOpenAiCompatBaseUrl();
  const compatDefault = process.env.LLM_MODEL?.trim() || "gpt-4o-mini";

  return [
    {
      id: "gemini",
      label: "Google Gemini",
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      defaultModel: geminiDefault,
      models: unique([geminiDefault, ...GEMINI_DEFAULT_MODELS]),
      envKeyHint: "GEMINI_API_KEY",
      inputCostPer1M: Number(process.env.EVAL_INPUT_COST_PER_1M ?? 0.15),
      outputCostPer1M: Number(process.env.EVAL_OUTPUT_COST_PER_1M ?? 0.6),
    },
    {
      id: "groq",
      label: "Groq",
      configured: Boolean(process.env.GROQ_API_KEY?.trim()),
      defaultModel: groqDefault,
      models: unique([groqDefault, ...(groqModelsCache?.models ?? GROQ_DEFAULT_MODELS)]),
      envKeyHint: "GROQ_API_KEY",
      inputCostPer1M: Number(process.env.GROQ_INPUT_COST_PER_1M ?? 0.15),
      outputCostPer1M: Number(process.env.GROQ_OUTPUT_COST_PER_1M ?? 0.6),
    },
    {
      id: "openrouter",
      label: "OpenRouter",
      configured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      defaultModel: openRouterDefault,
      models: unique([openRouterDefault, ...OPENROUTER_DEFAULT_MODELS]),
      envKeyHint: "OPENROUTER_API_KEY",
      inputCostPer1M: Number(process.env.OPENROUTER_INPUT_COST_PER_1M ?? 0.15),
      outputCostPer1M: Number(process.env.OPENROUTER_OUTPUT_COST_PER_1M ?? 0.6),
    },
    {
      id: "openai_compat",
      label: "OpenAI-Compatible",
      configured: Boolean(process.env.LLM_API_KEY?.trim() && compatBaseUrl),
      defaultModel: compatDefault,
      models: unique([compatDefault]),
      envKeyHint: "LLM_BASE_URL + LLM_API_KEY",
      inputCostPer1M: Number(process.env.EVAL_INPUT_COST_PER_1M ?? 0.15),
      outputCostPer1M: Number(process.env.EVAL_OUTPUT_COST_PER_1M ?? 0.6),
    },
  ];
}

export async function getLlmProvidersLive(): Promise<LlmProviderDescriptor[]> {
  const groqModels = await getGroqAvailableModels();
  const providers = getLlmProviders();
  return providers.map((p) => {
    if (p.id !== "groq") return p;
    const defaultModel = groqModels.includes(p.defaultModel)
      ? p.defaultModel
      : (groqModels[0] ?? p.defaultModel);
    return { ...p, defaultModel, models: groqModels };
  });
}

export function getDefaultLlmSelection(): LlmSelection {
  const providers = getLlmProviders();
  const envPref = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const envMatch = providers.find((p) => p.id === envPref && p.configured);
  if (envMatch) {
    return { provider: envMatch.id, model: envMatch.defaultModel };
  }
  const firstConfigured = providers.find((p) => p.configured);
  if (firstConfigured) {
    return { provider: firstConfigured.id, model: firstConfigured.defaultModel };
  }
  return { provider: "gemini", model: providers[0].defaultModel };
}

export function resolveLlmSelection(requested?: {
  provider?: string;
  model?: string;
}): LlmSelection {
  const providers = getLlmProviders();
  const fallback = getDefaultLlmSelection();
  const reqProv = requested?.provider?.trim().toLowerCase();
  const descriptor =
    providers.find((p) => p.id === reqProv) ??
    providers.find((p) => p.id === fallback.provider) ??
    providers[0];

  const reqModel = requested?.model?.trim();
  const model =
    reqModel && SAFE_MODEL_ID_REGEX.test(reqModel) ? reqModel : descriptor.defaultModel;

  return { provider: descriptor.id, model };
}

export function getProviderDescriptor(providerId: LlmProviderId): LlmProviderDescriptor {
  return getLlmProviders().find((p) => p.id === providerId) ?? getLlmProviders()[0];
}

export function estimateProviderCostUsd(
  providerId: LlmProviderId,
  inputTokens: number,
  outputTokens: number
): number {
  const desc = getProviderDescriptor(providerId);
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * desc.inputCostPer1M +
    (Math.max(0, outputTokens) / 1_000_000) * desc.outputCostPer1M;
  return Number(cost.toFixed(6));
}

export function getMissingKeyMessage(providerId: LlmProviderId): string {
  const desc = getProviderDescriptor(providerId);
  return `${desc.label} is not configured on the server yet. Add ${desc.envKeyHint} in Settings → Secrets (or server .env) to enable ${desc.label}.`;
}

export async function callOpenAiCompatChat(params: {
  provider: "groq" | "openrouter" | "openai_compat";
  model: string;
  messages: OpenAiChatMessage[];
  tools: OpenAiToolDef[];
}): Promise<{
  content: string;
  toolCalls: OpenAiToolCall[];
  inputTokens: number;
  outputTokens: number;
}> {
  const isGroq = params.provider === "groq";
  const isOpenRouter = params.provider === "openrouter";

  const apiKey = isGroq
    ? process.env.GROQ_API_KEY?.trim()
    : isOpenRouter
      ? process.env.OPENROUTER_API_KEY?.trim()
      : process.env.LLM_API_KEY?.trim();

  const baseUrl = isGroq
    ? "https://api.groq.com/openai/v1"
    : isOpenRouter
      ? "https://openrouter.ai/api/v1"
      : getSafeOpenAiCompatBaseUrl();

  const providerLabel = isGroq ? "Groq" : isOpenRouter ? "OpenRouter" : "LLM";
  const envHint = isGroq
    ? "GROQ_API_KEY"
    : isOpenRouter
      ? "OPENROUTER_API_KEY"
      : "LLM_API_KEY";

  if (!apiKey || !baseUrl) {
    throw new Error(getMissingKeyMessage(params.provider));
  }

  const endpoint = baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (isOpenRouter) {
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      headers["HTTP-Referer"] = appUrl;
    }
    headers["X-Title"] = "Twiggy Genie";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        tools: params.tools,
        tool_choice: "auto",
        temperature: 0.2,
      }),
      signal: controller.signal,
    });

    const rawText = await res.text();
    let payload: {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: OpenAiToolCall[];
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
      };
      error?: { message?: string } | string;
    } = {};

    try {
      payload = JSON.parse(rawText);
    } catch {
      // handled below if !res.ok
    }

    if (!res.ok) {
      const errMsg = redactSecretLikeText(
        typeof payload.error === "string"
          ? payload.error
          : payload.error?.message || rawText.slice(0, 240) || `HTTP ${res.status}`
      );
      if (res.status === 401) {
        throw new Error(
          `${providerLabel} API key was rejected (401). Check ${envHint} in Settings → Secrets (or server .env).`
        );
      }
      throw new Error(`${providerLabel} error (${res.status}): ${errMsg}`);
    }

    const msg = payload.choices?.[0]?.message;
    return {
      content: typeof msg?.content === "string" ? msg.content.trim() : "",
      toolCalls: Array.isArray(msg?.tool_calls) ? msg.tool_calls : [],
      inputTokens: Number(payload.usage?.prompt_tokens ?? 0),
      outputTokens: Number(payload.usage?.completion_tokens ?? 0),
    };
  } finally {
    clearTimeout(timer);
  }
}
