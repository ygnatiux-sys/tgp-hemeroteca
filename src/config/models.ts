// ─────────────────────────────────────────────────────────────────────────────
// TGP Hemeroteca — Capa Central de Modelos Gemini 3.x (Astro / Scripts)
// Política de 3 niveles por variable de entorno (Etapa A):
//   - FAST  (GEMINI_MODEL_FAST)  : gemini-3.5-flash-lite
//   - SMART (GEMINI_MODEL_SMART) : gemini-3.8-flash
//   - PRO   (GEMINI_MODEL_PRO)   : gemini-3.1-pro-preview
// ─────────────────────────────────────────────────────────────────────────────

export type GeminiTier = 'FAST' | 'SMART' | 'PRO';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

const envObj: Record<string, string | undefined> =
  typeof process !== 'undefined' && process.env ? process.env : {};

export const GEMINI_MODEL_FAST = (envObj.GEMINI_MODEL_FAST || 'gemini-3.5-flash-lite').trim();
export const GEMINI_MODEL_SMART = (envObj.GEMINI_MODEL_SMART || 'gemini-3.8-flash').trim();
export const GEMINI_MODEL_PRO = (envObj.GEMINI_MODEL_PRO || 'gemini-3.1-pro-preview').trim();

export const MODEL_BY_TIER: Record<GeminiTier, string> = {
  FAST: GEMINI_MODEL_FAST,
  SMART: GEMINI_MODEL_SMART,
  PRO: GEMINI_MODEL_PRO,
};

const FALLBACK_CHAIN: Record<GeminiTier, GeminiTier[]> = {
  PRO: ['PRO', 'SMART', 'FAST'],
  SMART: ['SMART', 'FAST'],
  FAST: ['FAST'],
};

const DEPRECATED_GEN_PARAMS = new Set([
  'temperature',
  'topP',
  'top_p',
  'topK',
  'top_k',
  'candidateCount',
  'candidate_count',
  'thinkingBudget',
  'thinking_budget',
]);

export function getModelForTier(tier: GeminiTier): string {
  return MODEL_BY_TIER[tier];
}

export function resolveThinkingLevel(
  tier: GeminiTier,
  modelName: string,
  requested?: ThinkingLevel
): ThinkingLevel {
  const isLite = /flash-lite/i.test(modelName);
  const defaultLevel: ThinkingLevel =
    tier === 'FAST' ? (isLite ? 'minimal' : 'low') : tier === 'SMART' ? 'low' : 'medium';
  const level = requested || defaultLevel;
  if (level === 'minimal' && !isLite) return 'low';
  return level;
}

export function buildGenConfig(
  tier: GeminiTier,
  options: {
    thinkingLevel?: ThinkingLevel;
    maxOutputTokens?: number;
    responseMimeType?: string;
    responseSchema?: unknown;
    extra?: Record<string, unknown>;
  } = {},
  modelOverride?: string
): Record<string, unknown> {
  const modelName = modelOverride || getModelForTier(tier);
  const thinkingLevel = resolveThinkingLevel(tier, modelName, options.thinkingLevel);
  const cfg: Record<string, unknown> = {
    thinkingConfig: { thinkingLevel },
  };
  if (options.maxOutputTokens !== undefined) cfg.maxOutputTokens = options.maxOutputTokens;
  if (options.responseMimeType !== undefined) cfg.responseMimeType = options.responseMimeType;
  if (options.responseSchema !== undefined) cfg.responseSchema = options.responseSchema;
  if (options.extra) {
    for (const [k, v] of Object.entries(options.extra)) {
      if (DEPRECATED_GEN_PARAMS.has(k) || k === 'thinkingConfig') continue;
      if (v !== undefined) cfg[k] = v;
    }
  }
  return cfg;
}

export function isModelUnavailableError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { status?: number; code?: number; message?: string };
  if (anyErr.status === 404 || anyErr.code === 404) return true;
  const msg = String(anyErr.message || err).toLowerCase();
  return (
    msg.includes('http 404') ||
    msg.includes('not_found') ||
    msg.includes('is not found for api version') ||
    msg.includes('no longer available') ||
    msg.includes('deprecated')
  );
}

export async function callGeminiWithFallback<T>(
  initialTier: GeminiTier,
  executor: (ctx: { tier: GeminiTier; model: string; config: Record<string, unknown> }) => Promise<T>,
  options: {
    thinkingLevel?: ThinkingLevel;
    maxOutputTokens?: number;
    responseMimeType?: string;
    initialModelOverride?: string;
  } = {}
): Promise<{ result: T; modelUsed: string; tierUsed: GeminiTier; fallbackTriggered: boolean; failedModels: string[] }> {
  const chain = FALLBACK_CHAIN[initialTier];
  const failedModels: string[] = [];
  let lastError: unknown;

  for (let i = 0; i < chain.length; i++) {
    const tier = chain[i];
    const model = i === 0 && options.initialModelOverride ? options.initialModelOverride : getModelForTier(tier);
    const config = buildGenConfig(tier, options, model);
    try {
      const result = await executor({ tier, model, config });
      return { result, modelUsed: model, tierUsed: tier, fallbackTriggered: failedModels.length > 0, failedModels };
    } catch (err) {
      lastError = err;
      if (isModelUnavailableError(err) && i < chain.length - 1) {
        failedModels.push(model);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}
