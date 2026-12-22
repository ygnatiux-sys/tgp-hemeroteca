/**
 * tools/tgp-shorts-engine/scripts/prepare-props.ts
 * Construye `src/active-props.generated.json` y sincroniza los archivos que ya existan
 * en `episodes/<slug>/cache/` y `flow_overrides/` hacia `public/episodes/<slug>/`
 * para que Remotion Studio (`preview`) y `render:short` funcionen incluso sin caché ($0).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EpisodeSchema, SHORT_FPS } from '../src/schema/episode.js';
import { buildSceneSubtitleBlocks, readWavDurationSec } from './connectors/tts-ivc.js';
import type { RuntimeSceneAsset, TgpShortProps } from '../src/types/runtime.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_ROOT = path.resolve(__dirname, '..');

function copyIfExists(src: string, dest: string): boolean {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

export function prepareEpisodeProps(slug: string): {
  props: TgpShortProps;
  totalFrames: number;
  propsPath: string;
} {
  const episodeDir = path.join(ENGINE_ROOT, 'episodes', slug);
  const episodePath = path.join(episodeDir, 'episode.json');
  if (!fs.existsSync(episodePath)) {
    throw new Error(`No existe ${episodePath}`);
  }

  const episode = EpisodeSchema.parse(JSON.parse(fs.readFileSync(episodePath, 'utf8')));
  const cacheDir = path.join(episodeDir, 'cache');
  const flowDir = path.join(episodeDir, 'flow_overrides');
  const publicEpDir = path.join(ENGINE_ROOT, 'public', 'episodes', slug);
  fs.mkdirSync(publicEpDir, { recursive: true });

  const timingsPath = path.join(cacheDir, 'timings.json');
  const timings = fs.existsSync(timingsPath) ? JSON.parse(fs.readFileSync(timingsPath, 'utf8')) : null;

  const creditsPath = path.join(cacheDir, 'credits.json');
  const credits = fs.existsSync(creditsPath) ? JSON.parse(fs.readFileSync(creditsPath, 'utf8')) : {};

  const assetsByScene: Record<string, RuntimeSceneAsset> = {};
  let cursor = 0;

  for (let idx = 0; idx < episode.scenes.length; idx++) {
    const scene = episode.scenes[idx];
    const sceneTiming = timings?.scenes?.[scene.id];
    // Audio WAV (si ya existe en cache/) — SIEMPRE leer la duración real del WAV para cero superposición
    const wavFile = `${scene.id}.wav`;
    const wavCachePath = path.join(cacheDir, wavFile);
    const hasAudio = copyIfExists(wavCachePath, path.join(publicEpDir, wavFile));
    const realWavSec = hasAudio ? readWavDurationSec(wavCachePath) : 0;
    const durationSec = realWavSec > 0
      ? Math.round((realWavSec + 0.25) * 1000) / 1000
      : Number(sceneTiming?.durationSec || scene.targetDurationSec);

    // Media visual (prioridad: flow_overrides -> cache -> placeholder $0)
    let mediaPublicPath: string | null = null;
    let mediaSource: RuntimeSceneAsset['mediaSource'] = 'placeholder';

    if (scene.type === 'veo_video') {
      const flowSrc = path.join(flowDir, scene.flowOverrideFile);
      const cacheSrc = path.join(cacheDir, `${scene.id}.mp4`);
      if (copyIfExists(flowSrc, path.join(publicEpDir, `${scene.id}.mp4`))) {
        mediaPublicPath = `episodes/${slug}/${scene.id}.mp4`;
        mediaSource = 'flow_override';
      } else if (copyIfExists(cacheSrc, path.join(publicEpDir, `${scene.id}.mp4`))) {
        mediaPublicPath = `episodes/${slug}/${scene.id}.mp4`;
        mediaSource = 'cache';
      }
    } else if (scene.type === 'map_3d') {
      const cacheSrc = path.join(cacheDir, `${scene.id}.mp4`);
      if (copyIfExists(cacheSrc, path.join(publicEpDir, `${scene.id}.mp4`))) {
        mediaPublicPath = `episodes/${slug}/${scene.id}.mp4`;
        mediaSource = 'cache';
      }
    } else if (scene.type === 'wikimedia_photo') {
      for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
        const fname = `${scene.id}.${ext}`;
        if (copyIfExists(path.join(cacheDir, fname), path.join(publicEpDir, fname))) {
          mediaPublicPath = `episodes/${slug}/${fname}`;
          mediaSource = 'cache';
          break;
        }
      }
    }

    const credit = credits[scene.id];
    const creditLabel = credit
      ? `Archivo: ${credit.author} · ${credit.license}`
      : scene.type === 'wikimedia_photo'
        ? `Archivo: ${scene.creditAuthor || 'Wikimedia Commons'} (${scene.creditLicense || 'CC BY-SA'})`
        : null;

    const subtitles =
      Array.isArray(sceneTiming?.blocks) && sceneTiming.blocks.length > 0
        ? sceneTiming.blocks
        : buildSceneSubtitleBlocks(scene.subtitleDisplay, durationSec);

    assetsByScene[scene.id] = {
      sceneId: scene.id,
      durationSec,
      audioPublicPath: hasAudio ? `episodes/${slug}/${wavFile}` : null,
      mediaPublicPath,
      mediaSource,
      creditLabel,
      subtitles,
    };

    const durFrames = Math.max(SHORT_FPS * 2, Math.round(durationSec * SHORT_FPS));
    const from = cursor;
    cursor = from + durFrames;
  }

  const outroFrames = Math.max(SHORT_FPS, Math.round((episode.outro.durationSec || 2) * SHORT_FPS));
  const totalFrames = Math.max(SHORT_FPS * 5, cursor + outroFrames);

  const props: TgpShortProps = { episode, assetsByScene };
  const propsPath = path.join(ENGINE_ROOT, 'src', 'active-props.generated.json');
  fs.writeFileSync(propsPath, JSON.stringify({ props, totalFrames }, null, 2) + '\n', 'utf8');

  return { props, totalFrames, propsPath };
}
