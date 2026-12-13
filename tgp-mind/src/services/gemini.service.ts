// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Servicio Unificado de Gemini AI (Flash 0.3 vs Pro Ensayos)
// ─────────────────────────────────────────────────────────────────────────────
import { GoogleGenAI } from '@google/genai';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { GEMINI_API_KEY } from '../config/env.js';
import {
  GEMINI_MODEL_FAST,
  GEMINI_MODEL_SMART,
  GEMINI_MODEL_PRO,
  callGeminiWithFallback,
  type GeminiTier,
} from '../config/models.js';
import {
  getPromptEngineConfig,
  SNACK_HOOK_SYSTEM_PROMPT,
  PRODUCTION_ESSAY_SYSTEM_PROMPT,
} from '../ia/prompt-engine.js';
import { getHistory, pushToHistory, HistoryEntry } from '../ia/gemini.js';

export const genai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
export const googleAI = new GoogleGenerativeAI(GEMINI_API_KEY);

export interface MultimodalPart {
  inlineData?: {
    mimeType: string;
    data: string; // Base64
  };
  text?: string;
}

export interface GenerationOptions {
  model?: string;
  tier?: GeminiTier;
  temperature?: number;
  maxOutputTokens?: number;
  systemInstruction?: string;
  inlineData?: { mimeType: string; data: string };
}

function inferTier(options: GenerationOptions): GeminiTier {
  if (options.tier) return options.tier;
  const m = String(options.model || '').toLowerCase();
  if (m.includes('pro')) return 'PRO';
  if (m.includes('lite')) return 'FAST';
  return 'SMART';
}

/**
 * Genera contenido de texto o multimodal usando la capa central models.ts con runtime fallback.
 */
export async function generateContent(
  prompt: string,
  options: GenerationOptions = {}
): Promise<{ text: string; model: string; usage?: any }> {
  const tier = inferTier(options);
  const maxOutputTokens = options.maxOutputTokens || 4096;
  const systemInstruction = options.systemInstruction || SNACK_HOOK_SYSTEM_PROMPT;

  const contents: any[] = [{ text: prompt }];

  if (options.inlineData) {
    contents.push({
      inlineData: {
        mimeType: options.inlineData.mimeType,
        data: options.inlineData.data,
      },
    });
  }

  const { result: response, modelUsed } = await callGeminiWithFallback(
    tier,
    async ({ model, config }) =>
      genai.models.generateContent({
        model,
        contents,
        config: config as any,
      }),
    {
      contextLabel: 'gemini.service.generateContent',
      genOptions: {
        systemInstruction,
        maxOutputTokens,
      },
    }
  );

  return {
    text: response.text || '',
    model: modelUsed,
    usage: response.usageMetadata,
  };
}

/**
 * Generación de Snack / Hook / Consulta de Bot:
 * Usa GEMINI_MODEL_SMART (gemini-3.8-flash) con fallback automático a FAST.
 */
export async function generateSnack(
  topic: string,
  extraDirectives = '',
  inlineData?: { mimeType: string; data: string }
): Promise<string> {
  const userPrompt = extraDirectives
    ? `Tema: ${topic}\n\nDirectivas adicionales:\n${extraDirectives}`
    : `Genera un Snack/Hook analítico de alta densidad sobre: ${topic}`;

  const res = await generateContent(userPrompt, {
    tier: 'SMART',
    model: GEMINI_MODEL_SMART,
    maxOutputTokens: 1200,
    systemInstruction: SNACK_HOOK_SYSTEM_PROMPT,
    inlineData,
  });

  return res.text;
}

/**
 * Generación de Ensayo de Producción (opt-in Pro manual):
 * Usa GEMINI_MODEL_PRO (gemini-3.1-pro-preview) con fallback automático PRO -> SMART -> FAST.
 */
export async function generateProductionEssay(
  topic: string,
  modoLibrePrompt = ''
): Promise<string> {
  const userPrompt = `Escribe un ensayo reflexivo, denso y profundo para Hemeroteca TGP sobre: "${topic.trim()}".
Aplica estrictamente la arquitectura en 7 pasos y el anclaje material.
FORMATO MARKDOC (.mdoc): Utiliza exclusivamente Markdown puro sin etiquetas HTML (<div>, <p>, <span>, <br>).${
    modoLibrePrompt.trim() ? `\n\nDirectiva del autor:\n${modoLibrePrompt.trim()}` : ''
  }`;

  const res = await generateContent(userPrompt, {
    tier: 'PRO',
    model: GEMINI_MODEL_PRO,
    maxOutputTokens: 8192,
    systemInstruction: PRODUCTION_ESSAY_SYSTEM_PROMPT,
  });

  return res.text;
}

/**
 * Wrapper de chat retrocompatible con index.ts / TgpMindSidebar.
 */
export async function callChatGemini(
  sessionId: string,
  userMessage: string,
  usePro = false,
  overrideSystemPrompt?: string
): Promise<{ text: string; model: string }> {
  const tier: GeminiTier = usePro ? 'PRO' : 'SMART';
  const systemInstruction = overrideSystemPrompt || (usePro ? PRODUCTION_ESSAY_SYSTEM_PROMPT : SNACK_HOOK_SYSTEM_PROMPT);

  const history = getHistory(sessionId);
  const { result: responseText, modelUsed } = await callGeminiWithFallback(
    tier,
    async ({ model, config }) => {
      const chat = genai.chats.create({
        model,
        config: config as any,
        history: history.length > 0 ? history : undefined,
      });
      const response = await chat.sendMessage({ message: userMessage });
      return response.text ?? '';
    },
    {
      contextLabel: 'gemini.service.callChatGemini',
      genOptions: {
        systemInstruction,
        maxOutputTokens: usePro ? 8192 : 2048,
      },
    }
  );

  pushToHistory(sessionId, 'user', userMessage);
  pushToHistory(sessionId, 'model', responseText);

  return { text: responseText, model: modelUsed || (usePro ? GEMINI_MODEL_PRO : GEMINI_MODEL_FAST) };
}
