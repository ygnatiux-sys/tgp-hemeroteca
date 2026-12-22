/**
 * tools/tgp-shorts-engine/scripts/fetch-assets.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Preparador de insumos con caché local inteligente, prioridad Flow y candado Veo.
 *
 * Uso:
 *   npm run fetch:dry -- paracas-craneos                  # Simulacro $0
 *   npm run fetch -- paracas-craneos                      # Modo económico (sin Veo)
 *   npm run fetch -- paracas-craneos --allow-veo          # Autoriza Veo explícitamente
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngineEnv } from './load-env.js';
import { EpisodeSchema, type Episode } from '../src/schema/episode.js';
import {
  buildSceneSubtitleBlocks,
  readWavDurationSec,
  synthesizeSceneVoiceIvc,
  type EpisodeTimings,
  type SceneTiming,
} from './connectors/tts-ivc.js';
import { fetchWikimediaScenePhoto, type WikimediaCredit } from './connectors/wikimedia.js';
import { resolveVeoOrFlowScene, VEO_ESTIMATED_COST_USD_LABEL } from './connectors/veo-flow.js';
import { renderMap3DScene } from './connectors/cesium-3d.js';

loadEngineEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_ROOT = path.resolve(__dirname, '..');

function findExistingScenePhoto(cacheDir: string, sceneId: string): string | null {
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
    const candidate = path.join(cacheDir, `${sceneId}.${ext}`);
    if (fs.existsSync(candidate)) return `${sceneId}.${ext}`;
  }
  return null;
}

export async function runFetchAssets(
  slug: string,
  options: { dryRun?: boolean; allowVeo?: boolean } = {}
): Promise<{
  episode: Episode;
  paidApiCalls: number;
  cachedHits: number;
  flowHits: number;
  veoLockedCount: number;
}> {
  const { dryRun = false, allowVeo = false } = options;
  const episodeDir = path.join(ENGINE_ROOT, 'episodes', slug);
  const episodePath = path.join(episodeDir, 'episode.json');
  const cacheDir = path.join(episodeDir, 'cache');
  const flowDir = path.join(episodeDir, 'flow_overrides');

  if (!fs.existsSync(episodePath)) {
    throw new Error(`No existe ${episodePath}`);
  }

  const rawJson = JSON.parse(fs.readFileSync(episodePath, 'utf8'));
  const episode = EpisodeSchema.parse(rawJson);

  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(flowDir, { recursive: true });

  let paidApiCalls = 0;
  let cachedHits = 0;
  let flowHits = 0;
  let veoLockedCount = 0;

  const dryReportRows: Array<{
    sceneId: string;
    layer: string;
    status: string;
    costType: 'CACHED ($0)' | 'FLOW ($0)' | 'FREE API ($0)' | 'LOCKED ($0)' | 'PAID API' | 'STATIC ($0)';
    detail: string;
  }> = [];

  const timings: EpisodeTimings = {
    slug: episode.slug,
    mode: episode.subtitleTimingMode,
    totalAudioSec: 0,
    scenes: {},
  };

  const creditsPath = path.join(cacheDir, 'credits.json');
  const existingCredits: Record<string, WikimediaCredit> = fs.existsSync(creditsPath)
    ? JSON.parse(fs.readFileSync(creditsPath, 'utf8'))
    : {};

  for (const scene of episode.scenes) {
    // ── 1. VOZ IVC (.wav) + TIMINGS POR ESCENA ───────────────────────────────
    const wavName = `${scene.id}.wav`;
    const wavPath = path.join(cacheDir, wavName);
    let durationSec = scene.targetDurationSec;

    if (fs.existsSync(wavPath)) {
      cachedHits++;
      durationSec = readWavDurationSec(wavPath) || scene.targetDurationSec;
      dryReportRows.push({
        sceneId: scene.id,
        layer: 'voz_ivc',
        status: 'EN CACHÉ',
        costType: 'CACHED ($0)',
        detail: `${wavName} (${durationSec.toFixed(2)}s)`,
      });
    } else if (dryRun) {
      paidApiCalls++;
      dryReportRows.push({
        sceneId: scene.id,
        layer: 'voz_ivc',
        status: 'POR GENERAR',
        costType: 'PAID API',
        detail: `TTS IVC (${scene.narration.length} chars) -> ${wavName}`,
      });
    } else {
      console.log(`🎙️  [${scene.id}] Sintetizando voz IVC...`);
      durationSec = await synthesizeSceneVoiceIvc(scene.narration, wavPath);
      paidApiCalls++;
    }

    const sceneTiming: SceneTiming = {
      sceneId: scene.id,
      audioFile: wavName,
      durationSec,
      blocks: buildSceneSubtitleBlocks(scene.subtitleDisplay, durationSec),
    };
    timings.scenes[scene.id] = sceneTiming;
    timings.totalAudioSec += durationSec;

    // ── 2. INSUMO VISUAL POR TIPO DE ESCENA ──────────────────────────────────
    if (scene.type === 'map_3d') {
      const mp4Path = path.join(cacheDir, `${scene.id}.mp4`);
      if (fs.existsSync(mp4Path)) {
        cachedHits++;
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'map_3d (Cesium + Map Tiles)',
          status: 'EN CACHÉ',
          costType: 'CACHED ($0)',
          detail: `${scene.id}.mp4`,
        });
      } else if (dryRun) {
        paidApiCalls++;
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'map_3d (Cesium + Map Tiles)',
          status: 'POR GRABAR',
          costType: 'PAID API',
          detail: `Map Tiles 3D (${scene.coordinates.lat}, ${scene.coordinates.lng}) @ 30fps`,
        });
      } else {
        console.log(`🛰️  [${scene.id}] Grabando vuelo 3D CesiumJS (esperando allTilesLoaded)...`);
        await renderMap3DScene({ scene, durationSec, cacheDir });
        paidApiCalls++;
      }
    } else if (scene.type === 'wikimedia_photo') {
      const existingPhoto = findExistingScenePhoto(cacheDir, scene.id);
      if (existingPhoto && existingCredits[scene.id]) {
        cachedHits++;
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'wikimedia_photo',
          status: 'EN CACHÉ',
          costType: 'CACHED ($0)',
          detail: existingPhoto,
        });
      } else if (dryRun) {
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'wikimedia_photo',
          status: 'POR DESCARGAR',
          costType: 'FREE API ($0)',
          detail: `Wikimedia Commons query: "${scene.query}"`,
        });
      } else {
        console.log(`🏛️  [${scene.id}] Descargando Wikimedia Commons ("${scene.query}")...`);
        const credit = await fetchWikimediaScenePhoto({
          sceneId: scene.id,
          query: scene.query,
          exactUrl: scene.exactUrl,
          fallbackAuthor: scene.creditAuthor,
          fallbackLicense: scene.creditLicense,
          cacheDir,
        });
        existingCredits[scene.id] = credit;
        fs.writeFileSync(creditsPath, JSON.stringify(existingCredits, null, 2) + '\n', 'utf8');
      }
    } else if (scene.type === 'veo_video') {
      const flowPath = path.join(flowDir, scene.flowOverrideFile);
      const cacheMp4 = path.join(cacheDir, `${scene.id}.mp4`);

      if (fs.existsSync(flowPath)) {
        flowHits++;
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'veo_video / Flow',
          status: 'FLOW OVERRIDE',
          costType: 'FLOW ($0)',
          detail: `flow_overrides/${scene.flowOverrideFile} (prioridad manual)`,
        });
        if (!dryRun) {
          fs.copyFileSync(flowPath, cacheMp4);
        }
      } else if (fs.existsSync(cacheMp4)) {
        cachedHits++;
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'veo_video / Flow',
          status: 'EN CACHÉ',
          costType: 'CACHED ($0)',
          detail: `${scene.id}.mp4`,
        });
      } else if (!allowVeo) {
        veoLockedCount++;
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'veo_video / Flow',
          status: 'CANDADO VEO',
          costType: 'LOCKED ($0)',
          detail: `Sin flow_overrides/${scene.flowOverrideFile} — usar --allow-veo (${VEO_ESTIMATED_COST_USD_LABEL})`,
        });
        if (!dryRun) {
          await resolveVeoOrFlowScene({
            sceneId: scene.id,
            prompt: scene.prompt,
            durationSec,
            flowOverrideFile: scene.flowOverrideFile,
            flowOverridesDir: flowDir,
            cacheDir,
            allowVeo: false,
          });
        }
      } else if (dryRun) {
        paidApiCalls++;
        dryReportRows.push({
          sceneId: scene.id,
          layer: 'veo_video / Flow',
          status: 'AUTORIZADO (--allow-veo)',
          costType: 'PAID API',
          detail: `Vertex AI Veo 9:16 (${VEO_ESTIMATED_COST_USD_LABEL})`,
        });
      } else {
        console.log(`🎬 [${scene.id}] Generando clip vertical 9:16 con Vertex AI Veo (--allow-veo)...`);
        await resolveVeoOrFlowScene({
          sceneId: scene.id,
          prompt: scene.prompt,
          durationSec,
          flowOverrideFile: scene.flowOverrideFile,
          flowOverridesDir: flowDir,
          cacheDir,
          allowVeo: true,
        });
        paidApiCalls++;
      }
    } else if (scene.type === 'text_card') {
      dryReportRows.push({
        sceneId: scene.id,
        layer: 'text_card',
        status: 'NATIVO REMOTION',
        costType: 'STATIC ($0)',
        detail: scene.headline,
      });
    }
  }

  if (dryRun) {
    const hasVoiceId = Boolean(process.env.TGP_CUSTOM_VOICE_ID || process.env.TGP_VOICE_ID);
    const hasCreds = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
    const hasMapKey = Boolean(process.env.GOOGLE_MAPS_TILE_API_KEY);
    const hasGemini = Boolean(process.env.GEMINI_API_KEY);

    console.log('\n╔══════════════════════════════════════════════════════════════════════════════╗');
    console.log(`║  TGP SHORTS ENGINE — DRY-RUN REPORT (${episode.slug.toUpperCase()})`);
    console.log('╚══════════════════════════════════════════════════════════════════════════════╝');
    console.log(`• Esquema EpisodeSchema: ✅ VÁLIDO (${episode.scenes.length} escenas, ~${timings.totalAudioSec.toFixed(1)}s + ${episode.outro.durationSec}s outro)`);
    console.log(`• Modo Veo: ${allowVeo ? '⚠️  AUTORIZADO (--allow-veo)' : '🔒 BLOQUEADO POR DEFECTO ($0)'}`);
    console.log(`• Env reciclado: TGP_CUSTOM_VOICE_ID=${hasVoiceId ? '✅' : '❌'} | GOOGLE_APPLICATION_CREDENTIALS=${hasCreds ? '✅' : '❌'} | GOOGLE_MAPS_TILE_API_KEY=${hasMapKey ? '✅' : '❌'} | GEMINI_API_KEY=${hasGemini ? '✅' : '❌'}\n`);
    console.table(dryReportRows);

    if (veoLockedCount > 0) {
      console.warn(
        `⚠️  AVISO SUAVE (CANDADO VEO): ${veoLockedCount} escena(s) sin clip en flow_overrides/. ` +
          `Se salteará Veo ($0, costo evitado: ${VEO_ESTIMATED_COST_USD_LABEL}). ` +
          `Para generarla con Veo agregá --allow-veo, o soltá tu MP4 manual en flow_overrides/.`
      );
    }

    console.log(`\nRESUMEN DRY-RUN:`);
    console.log(`  • En caché local ($0):   ${cachedHits}`);
    console.log(`  • Flow overrides ($0):   ${flowHits}`);
    console.log(`  • Veo bloqueado ($0):    ${veoLockedCount}`);
    console.log(`  • Llamadas APIs pagas:   ${paidApiCalls}\n`);
    return { episode, paidApiCalls, cachedHits, flowHits, veoLockedCount };
  }

  timings.totalAudioSec = Math.round(timings.totalAudioSec * 1000) / 1000;
  fs.writeFileSync(path.join(cacheDir, 'timings.json'), JSON.stringify(timings, null, 2) + '\n', 'utf8');
  fs.writeFileSync(creditsPath, JSON.stringify(existingCredits, null, 2) + '\n', 'utf8');

  console.log(`\n✅ Fetch completado para "${slug}". Timings y créditos guardados en cache/.`);
  return { episode, paidApiCalls, cachedHits, flowHits, veoLockedCount };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const allowVeo = args.includes('--allow-veo');
  const slug = args.find((a) => !a.startsWith('--')) || 'paracas-craneos';
  runFetchAssets(slug, { dryRun, allowVeo }).catch((err) => {
    console.error('\n❌ ERROR en fetch-assets:', err);
    process.exit(1);
  });
}
