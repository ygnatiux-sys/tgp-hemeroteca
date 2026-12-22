/**
 * tools/tgp-shorts-engine/scripts/connectors/veo-flow.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Conector Veo + Ranura Manual Prioritaria Flow (CON CANDADO ECONÓMICO):
 *  1) Prioridad 1 ($0): `episodes/<slug>/flow_overrides/<flowOverrideFile>`
 *  2) Prioridad 2 ($0): `episodes/<slug>/cache/<sceneId>.mp4`
 *  3) Prioridad 3 (Candado por defecto): Si NO se pasó `--allow-veo`, muestra
 *     un aviso suave (soft warning) con costo estimado y saltea Veo sin romper
 *     el pipeline (Remotion renderiza un marcador limpio o podés soltar un clip de Flow).
 *  4) Solo si `allowVeo === true`, llama a Vertex AI / Gemini Veo en 9:16.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

export const VEO_ESTIMATED_COST_USD_LABEL = '~USD $0.35–$0.75 por clip (5–8s)';

export interface VeoResolveResult {
  source: 'flow_override' | 'cache' | 'skipped_budget_lock' | 'veo_api';
  localPath: string | null;
}

export async function resolveVeoOrFlowScene(params: {
  sceneId: string;
  prompt: string;
  durationSec: number;
  flowOverrideFile: string;
  flowOverridesDir: string;
  cacheDir: string;
  allowVeo: boolean;
}): Promise<VeoResolveResult> {
  const { sceneId, prompt, durationSec, flowOverrideFile, flowOverridesDir, cacheDir, allowVeo } = params;
  const flowPath = path.join(flowOverridesDir, flowOverrideFile);
  const cachePath = path.join(cacheDir, `${sceneId}.mp4`);

  // 1) Prioridad absoluta: clip manual de Google Flow ($0)
  if (fs.existsSync(flowPath)) {
    fs.copyFileSync(flowPath, cachePath);
    return { source: 'flow_override', localPath: cachePath };
  }

  // 2) Caché ya existente ($0)
  if (fs.existsSync(cachePath)) {
    return { source: 'cache', localPath: cachePath };
  }

  // 3) Candado económico por defecto: nunca llamar a Veo automáticamente
  if (!allowVeo) {
    console.warn(
      `\n⚠️  [CANDADO VEO · ${sceneId}] Sin archivo en flow_overrides/${flowOverrideFile} y --allow-veo no fue activado.`
    );
    console.warn(
      `   Costo estimado si activás Veo: ${VEO_ESTIMATED_COST_USD_LABEL}.`
    );
    console.warn(
      `   → Salteando Veo ($0). Podés soltar un clip manual en flow_overrides/${flowOverrideFile} o re-ejecutar con --allow-veo.\n`
    );
    return { source: 'skipped_budget_lock', localPath: null };
  }

  // 4) Generación explícitamente autorizada con --allow-veo (9:16)
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const project = (process.env.GCP_PROJECT_ID || 'tgp-mind').trim();
  const location = (process.env.GCP_LOCATION || 'us-central1').trim();
  const veoModel = (process.env.VEO_MODEL || 'veo-2.0-generate-001').trim();

  const ai = apiKey
    ? new GoogleGenAI({ apiKey })
    : new GoogleGenAI({ vertexai: true, project, location });

  let operation = await ai.models.generateVideos({
    model: veoModel,
    prompt,
    config: {
      aspectRatio: '9:16',
      durationSeconds: Math.min(8, Math.max(5, Math.round(durationSec))),
      numberOfVideos: 1,
    },
  });

  const maxWaitMs = 5 * 60 * 1000;
  const started = Date.now();
  while (!operation.done) {
    if (Date.now() - started > maxWaitMs) {
      throw new Error(`[Veo] Timeout esperando generación de ${sceneId}`);
    }
    await new Promise((r) => setTimeout(r, 8000));
    operation = await ai.operations.getVideosOperation({ operation });
  }

  const videoObj = operation.response?.generatedVideos?.[0]?.video;
  if (!videoObj) {
    throw new Error(`[Veo] Respuesta sin video para ${sceneId}`);
  }

  if (videoObj.videoBytes) {
    fs.writeFileSync(cachePath, Buffer.from(videoObj.videoBytes, 'base64'));
  } else if (videoObj.uri) {
    const dlUrl = apiKey && !videoObj.uri.includes('key=')
      ? `${videoObj.uri}${videoObj.uri.includes('?') ? '&' : '?'}key=${apiKey}`
      : videoObj.uri;
    const res = await fetch(dlUrl);
    if (!res.ok) {
      throw new Error(`[Veo] Error descargando video ${res.status}`);
    }
    fs.writeFileSync(cachePath, Buffer.from(await res.arrayBuffer()));
  } else {
    throw new Error(`[Veo] Formato de video no reconocido en respuesta de ${sceneId}`);
  }

  return { source: 'veo_api', localPath: cachePath };
}
