/**
 * src/lib/agenda/analyst.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pasos B y C del barrido nocturno Agenda TGP:
 *  - Paso B (Filtro rápido): AGENDA_MODEL_FILTER -> default GEMINI_MODEL_FAST
 *  - Paso C (Analista JSON estricto): AGENDA_MODEL_ANALYST -> fallback AGENDA_MODEL_FALLBACK
 *  - Taxonomía cerrada 00..07, regla estricta HITL para Rubro 00, rúbrica 0-10 anti-inflación.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { GoogleGenAI } from '@google/genai';
import { GEMINI_MODEL_FAST, GEMINI_MODEL_SMART } from '../../config/models.ts';
import type { AgendaEstado, RamoCode } from './turso';

export interface AgendaModelConfig {
  apiKey: string;
  filterModel: string;
  analystModel: string;
  fallbackModel: string;
}

export interface FilterResult {
  classification: 'TRONCAL_01_07' | 'COTIDIANO_00';
  reason: string;
  model_used: string;
}

export interface ExtractedDecisionUnit {
  ramo_code: RamoCode;
  sub_rama: string;
  cruce_ramo: RamoCode | null;
  titulo: string;
  resumen_ejecutivo: string;
  detalles_tecnicos: string;
  propuesta_ia: string | null;
  score_impacto: number;
  score_viabilidad: number;
  score_claridad: number;
  score_total: number;
  estado: AgendaEstado;
  suggested_done_hint: string | null;
}

export interface AnalysisResult {
  filter: FilterResult;
  items: ExtractedDecisionUnit[];
  model_used: string;
}

const VALID_RAMOS = new Set<RamoCode>(['00', '01', '02', '03', '04', '05', '06', '07']);

export function resolveAgendaModels(env?: Record<string, any>): AgendaModelConfig {
  const src = env || (typeof process !== 'undefined' ? process.env : {});
  const apiKey = String(src.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('[Agenda Analyst] Falta GEMINI_API_KEY en el entorno.');
  }

  const filterModel = String(
    src.AGENDA_MODEL_FILTER || src.GEMINI_MODEL_FILTER || GEMINI_MODEL_FAST
  ).trim();
  const analystModel = String(
    src.AGENDA_MODEL_ANALYST || src.GEMINI_MODEL_ANALYST || GEMINI_MODEL_SMART
  ).trim();
  const fallbackModel = String(
    src.AGENDA_MODEL_FALLBACK || src.GEMINI_MODEL_FALLBACK || GEMINI_MODEL_FAST
  ).trim();

  return { apiKey, filterModel, analystModel, fallbackModel };
}

function clamp(val: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;
}

function normalizeRamo(raw: unknown, fallback: RamoCode = '00'): RamoCode {
  const str = String(raw || '').trim().padStart(2, '0') as RamoCode;
  return VALID_RAMOS.has(str) ? str : fallback;
}

function computeDeterministicEstado(ramo: RamoCode, scoreTotal: number): AgendaEstado {
  if (ramo === '00') return 'REVISION_HITL';
  if (scoreTotal >= 8.0) return 'LISTO_PARA_CODEAR';
  if (scoreTotal >= 4.0) return 'FALTA_REFINAMIENTO';
  return 'SEMILLA_RECOMENDADA';
}

function parseJsonSafe(rawText: string): any {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

export async function runFastFilter(
  ai: GoogleGenAI,
  config: AgendaModelConfig,
  title: string,
  markdown: string
): Promise<FilterResult> {
  const prompt = `Sos el filtro rápido de Agenda TGP (The Great Puzzle Project & Ygnatiux).
Clasificá si este chat contiene sustancia de desarrollo, estrategia, editorial, negocios o proyectos (Ramos 01..07) o si pertenece al bloque personal/cotidiano (00 · COTIDIANO & SERENDIPIA: compras, guitarras, idiomas sueltos, consultas varias).

Devolvé SOLO JSON válido:
{
  "classification": "TRONCAL_01_07" | "COTIDIANO_00",
  "reason": "1 frase breve"
}

TÍTULO: ${title}
CONTENIDO:
${markdown.slice(0, 6000)}`;

  try {
    const res = await ai.models.generateContent({
      model: config.filterModel,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: { responseMimeType: 'application/json' },
    });
    const text = res.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = parseJsonSafe(text);
    const classification =
      parsed.classification === 'COTIDIANO_00' ? 'COTIDIANO_00' : 'TRONCAL_01_07';
    return {
      classification,
      reason: String(parsed.reason || ''),
      model_used: config.filterModel,
    };
  } catch {
    return {
      classification: 'TRONCAL_01_07',
      reason: 'Fallback automático del filtro',
      model_used: config.filterModel,
    };
  }
}

const ANALYST_SYSTEM_PROMPT = `Sos el Analista de Unidades de Decisión de "Agenda TGP" (ecosistema The Great Puzzle Project & Ygnatiux, español rioplatense claro y llano).

TAXONOMÍA JERÁRQUICA CERRADA (Nivel 1 obligatorio):
- "01": DEV · Web & Grafo (Puzzles & Grafo, Astro / Scrollytelling, Hemeroteca & Alternative UI, Scriptorium & RAG)
- "02": DEV · Bots & Automatización (Bots Telegram/WhatsApp/Meta, Flujos GCP/Cloudflare/Colab, Audio/Voz/Video)
- "03": TGP · Historia & Editorial (Arqueosemiótica y Ensayos, Libros y Monografías, Fuentes/Archivo/Citas)
- "04": TGP · Alternative & Media (Alternative / Teorías Marginales, Podcasts y Guiones, Crónicas Visuales)
- "05": NEGOCIO · Cursos & Ventas (Conferencias R2/Schoolify/Kit, Ebooks Internacionales, Distribución y Pagos)
- "06": YGNATIUX · Apps & Juegos (Apps Android / Play Console, Edutainment y Prototipos, Juegos Contemplativos)
- "07": SEMILLAS · Radar 2027 (Ideas Crudas Alto Potencial, Nuevas Herramientas IA, Taller / Experimentos)
- "00": COTIDIANO & SERENDIPIA (Compras & Taller, Idiomas & Música, Consultas Varias, Serendipia TGP)

REGLAS ESTRICTAS:
1. Un chat largo con temas distintos DEBE separarse en múltiples Unidades de Decisión independientes (0 a N).
2. Resumen ejecutivo OBLIGATORIO en lenguaje natural llano (3-4 líneas) con esta estructura:
   "En este chat definimos [qué se hizo o propuso en llano]. Detalles técnicos: [rutas, archivos, herramientas o datos exactos]. Estado real: [qué quedó decidido, pendiente o ejecutado]."
3. RÚBRICA ANTI-INFLACIÓN (no regales 9/10):
   - score_impacto: 0.0 a 4.0 (impacto real en TGP / Ygnatiux; para 00 suele ser 0.0 a 1.5)
   - score_viabilidad: 0.0 a 3.0 (viabilidad técnica con la infra actual)
   - score_claridad: 0.0 a 3.0 (nivel de definición ejecutable)
4. REGLA OBLIGATORIA PARA RUBRO "00":
   - Toda ficha con ramo_code "00" DEBE incluir "propuesta_ia" explicando si es "Solo registro personal (sin vínculo con TGP)." o proponiendo un cruce concreto hacia un Ramo 01..07.
   - Si el chat mezcla temas puramente cotidianos (ej. guitarra + idioma), separá en fichas distintas dentro de "00" con su "propuesta_ia" propia.
5. Si el usuario menciona explícitamente haber terminado una tarea previa abierta, completá "suggested_done_hint" con una frase corta; si no, null.

Devolvé ÚNICAMENTE JSON válido con este formato:
{
  "items": [
    {
      "ramo_code": "01",
      "sub_rama": "2-3 palabras",
      "cruce_ramo": null,
      "titulo": "Nivel 3 dominante y concreto",
      "resumen_ejecutivo": "En este chat definimos ... Detalles técnicos: ... Estado real: ...",
      "detalles_tecnicos": "rutas, tablas, herramientas o acuerdos concretos",
      "propuesta_ia": null,
      "score_impacto": 3.0,
      "score_viabilidad": 2.5,
      "score_claridad": 2.5,
      "suggested_done_hint": null
    }
  ]
}`;

export async function analyzeChatToDecisionUnits(
  title: string,
  markdown: string,
  env?: Record<string, any>
): Promise<AnalysisResult> {
  const config = resolveAgendaModels(env);
  const ai = new GoogleGenAI({ apiKey: config.apiKey });

  // Paso B: Filtro rápido
  const filter = await runFastFilter(ai, config, title, markdown);

  const userPrompt = `Clasificación preliminar del filtro: ${filter.classification} (${filter.reason}).
TÍTULO DEL CHAT: ${title}

TRANSCRIPCIÓN MARKDOWN LIMPIA:
${markdown.slice(0, 28000)}`;

  const modelsToTry =
    config.analystModel === config.fallbackModel
      ? [config.analystModel]
      : [config.analystModel, config.fallbackModel];

  let parsed: any = null;
  let usedModel = config.analystModel;
  let lastErr: unknown = null;

  for (const modelName of modelsToTry) {
    try {
      const res = await ai.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        config: {
          systemInstruction: ANALYST_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
        },
      });
      const text = res.candidates?.[0]?.content?.parts?.[0]?.text || '{"items":[]}';
      parsed = parseJsonSafe(text);
      usedModel = modelName;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!parsed) {
    throw new Error(
      `[Agenda Analyst] Fallaron todos los modelos (${modelsToTry.join(', ')}): ${
        lastErr instanceof Error ? lastErr.message : String(lastErr)
      }`
    );
  }

  const rawItems: any[] = Array.isArray(parsed.items) ? parsed.items : [];
  const items: ExtractedDecisionUnit[] = rawItems.map((it) => {
    const ramo = normalizeRamo(
      it.ramo_code,
      filter.classification === 'COTIDIANO_00' ? '00' : '07'
    );
    const cruceRaw = it.cruce_ramo ? normalizeRamo(it.cruce_ramo, '00') : null;
    const cruce_ramo = cruceRaw && cruceRaw !== '00' && cruceRaw !== ramo ? cruceRaw : null;

    const score_impacto = clamp(it.score_impacto, 0, 4);
    const score_viabilidad = clamp(it.score_viabilidad, 0, 3);
    const score_claridad = clamp(it.score_claridad, 0, 3);
    const score_total = clamp(score_impacto + score_viabilidad + score_claridad, 0, 10);
    const estado = computeDeterministicEstado(ramo, score_total);

    const propuesta_ia =
      ramo === '00'
        ? String(it.propuesta_ia || 'Solo registro personal (sin vínculo con TGP).').trim()
        : it.propuesta_ia
          ? String(it.propuesta_ia).trim()
          : null;

    return {
      ramo_code: ramo,
      sub_rama: String(it.sub_rama || (ramo === '00' ? 'Consultas Varias' : 'General')).trim(),
      cruce_ramo,
      titulo: String(it.titulo || title).trim(),
      resumen_ejecutivo: String(it.resumen_ejecutivo || '').trim(),
      detalles_tecnicos: String(it.detalles_tecnicos || '').trim(),
      propuesta_ia,
      score_impacto,
      score_viabilidad,
      score_claridad,
      score_total,
      estado,
      suggested_done_hint: it.suggested_done_hint ? String(it.suggested_done_hint).trim() : null,
    };
  });

  return { filter, items, model_used: usedModel };
}
