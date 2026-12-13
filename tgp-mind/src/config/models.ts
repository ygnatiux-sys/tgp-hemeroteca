// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Capa Central de Modelos Gemini 3.x + Runtime Fallback
// Política de 3 niveles por variable de entorno (Etapa A):
//   - FAST  (GEMINI_MODEL_FAST)  : gemini-3.5-flash-lite  (tareas mecánicas / keywords / clasificación)
//   - SMART (GEMINI_MODEL_SMART) : gemini-3.8-flash       (editorial, HITL, curaduría visual, informes)
//   - PRO   (GEMINI_MODEL_PRO)   : gemini-3.1-pro-preview (solo opt-in manual: modo Pro / auditorías)
// ─────────────────────────────────────────────────────────────────────────────
import { TELEGRAM_DEV_TOKEN, TELEGRAM_TOKEN, XAVIER_CHAT_ID } from './env.js';

export type GeminiTier = 'FAST' | 'SMART' | 'PRO';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export const GEMINI_MODEL_FAST = (
  process.env.GEMINI_MODEL_FAST || 'gemini-3.5-flash-lite'
).trim();

export const GEMINI_MODEL_SMART = (
  process.env.GEMINI_MODEL_SMART || 'gemini-3.8-flash'
).trim();

export const GEMINI_MODEL_PRO = (
  process.env.GEMINI_MODEL_PRO || 'gemini-3.1-pro-preview'
).trim();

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
  const fallbackDefault: ThinkingLevel =
    tier === 'FAST' ? (isLite ? 'minimal' : 'low') : tier === 'SMART' ? 'low' : 'medium';

  const level = requested || fallbackDefault;
  // gemini-3.8-flash y modelos no-lite rechazan "minimal" con HTTP 400
  if (level === 'minimal' && !isLite) {
    return 'low';
  }
  return level;
}

export interface BuildGenConfigOptions {
  thinkingLevel?: ThinkingLevel;
  maxOutputTokens?: number;
  responseMimeType?: string;
  responseSchema?: unknown;
  systemInstruction?: unknown;
  tools?: unknown;
  extra?: Record<string, unknown>;
}

/**
 * Construye una configuración de generación limpia para Gemini 3.x:
 * - Elimina parámetros deprecados (temperature, topP, topK, candidateCount, thinkingBudget).
 * - Garantiza un thinkingLevel válido para el modelo de cada tier.
 */
export function buildGenConfig(
  tier: GeminiTier,
  options: BuildGenConfigOptions = {},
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
  if (options.systemInstruction !== undefined) cfg.systemInstruction = options.systemInstruction;
  if (options.tools !== undefined) cfg.tools = options.tools;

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
    msg.includes('model not found') ||
    msg.includes('deprecated')
  );
}

export async function notifyModelFallbackTelegram(
  failedModel: string,
  fallbackModel: string,
  contextLabel?: string
): Promise<void> {
  const botToken = TELEGRAM_DEV_TOKEN || TELEGRAM_TOKEN;
  if (!botToken || !XAVIER_CHAT_ID) return;

  const ctx = contextLabel ? ` (${contextLabel})` : '';
  const text = `⚠️ MODEL FALLBACK ACTIVADO${ctx}: falló ${failedModel}, respondí con ${fallbackModel}`;
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: XAVIER_CHAT_ID,
        text,
      }),
    });
  } catch (notifyErr: any) {
    console.warn('[models.ts] No se pudo enviar alerta de fallback a Telegram:', notifyErr?.message);
  }
}

export interface FallbackExecutionContext {
  tier: GeminiTier;
  model: string;
  config: Record<string, unknown>;
}

export interface FallbackResult<T> {
  result: T;
  modelUsed: string;
  tierUsed: GeminiTier;
  fallbackTriggered: boolean;
  failedModels: string[];
}

/**
 * Ejecuta una llamada a Gemini con respaldo automático en cadena (PRO -> SMART -> FAST)
 * ante HTTP 404 / modelo no disponible, registrando el evento y avisando a Telegram admin.
 */
export async function callGeminiWithFallback<T>(
  initialTier: GeminiTier,
  executor: (ctx: FallbackExecutionContext) => Promise<T>,
  options: {
    genOptions?: BuildGenConfigOptions;
    contextLabel?: string;
    initialModelOverride?: string;
    notifyOnFallback?: boolean;
  } = {}
): Promise<FallbackResult<T>> {
  const chain = FALLBACK_CHAIN[initialTier];
  const failedModels: string[] = [];
  let lastError: unknown;

  for (let i = 0; i < chain.length; i++) {
    const tier = chain[i];
    const model = i === 0 && options.initialModelOverride
      ? options.initialModelOverride
      : getModelForTier(tier);
    const config = buildGenConfig(tier, options.genOptions, model);

    try {
      const result = await executor({ tier, model, config });
      const fallbackTriggered = failedModels.length > 0;
      if (fallbackTriggered) {
        const failedStr = failedModels.join(', ');
        console.warn(`[models.ts] ⚠️ MODEL FALLBACK ACTIVADO: falló ${failedStr}, respondí con ${model}`);
        if (options.notifyOnFallback !== false) {
          void notifyModelFallbackTelegram(failedStr, model, options.contextLabel);
        }
      }
      return {
        result,
        modelUsed: model,
        tierUsed: tier,
        fallbackTriggered,
        failedModels,
      };
    } catch (err) {
      lastError = err;
      if (isModelUnavailableError(err) && i < chain.length - 1) {
        failedModels.push(model);
        console.warn(`[models.ts] Modelo no disponible (${model}), reintentando con tier ${chain[i + 1]}...`);
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}
