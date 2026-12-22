/**
 * tools/tgp-shorts-engine/src/schema/episode.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Esquema estricto (TypeScript + Zod) para fichas de episodios TGP Shorts.
 * Formato nativo: 9:16 vertical, 1080×1920, 30 fps.
 * Diseñado para ser 100% compatible como composición aditiva en Cloud Run `remotion-engine`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { z } from 'zod';

export const SHORT_WIDTH = 1080;
export const SHORT_HEIGHT = 1920;
export const SHORT_FPS = 30;

const BaseSceneSchema = z.object({
  /** Identificador estable de escena (ej. "scene_01"). Define nombres en cache/ y flow_overrides/. */
  id: z.string().regex(/^scene_\d{2}$/, 'Usá formato scene_01, scene_02, etc.'),
  /** Texto fonético limpio (sin símbolos ni abreviaturas) para que la voz clonada IVC no tropiece. */
  narration: z.string().min(10, 'La narración debe tener al menos 10 caracteres'),
  /** Texto editorial limpio para los subtítulos en pantalla (3 a 5 palabras por bloque). */
  subtitleDisplay: z.string().min(10, 'subtitleDisplay debe tener al menos 10 caracteres'),
  /** Duración objetivo en segundos (se ajusta a la duración real del WAV en Fase 2). */
  targetDurationSec: z.number().min(2).max(20),
  /** Volanta/etiqueta discreta opcional sobre la escena (ej. "PENÍNSULA DE PARACAS · PERÚ"). */
  locationTag: z.string().optional(),
  /** Cuadros de transición crossfade al entrar (6 a 10 frames por defecto). */
  transitionFrames: z.number().int().min(0).max(20).default(8),
});

export const Map3DSceneSchema = BaseSceneSchema.extend({
  type: z.literal('map_3d'),
  coordinates: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  camera: z.object({
    startAltitudeMeters: z.number().positive(),
    endAltitudeMeters: z.number().positive(),
    headingDeg: z.number().min(0).max(360).default(0),
    pitchDeg: z.number().min(-90).max(0).default(-45),
    orbitDeg: z.number().min(-180).max(180).default(18),
  }),
  /** Obligatorio esperar `allTilesLoaded` en CesiumJS y exportar a 30 fps constantes. */
  requireAllTilesLoaded: z.boolean().default(true),
  googleAttributionRequired: z.literal(true).default(true),
});

export const WikimediaPhotoSceneSchema = BaseSceneSchema.extend({
  type: z.literal('wikimedia_photo'),
  /** Consulta en Wikimedia Commons API si no se fija URL exacta. */
  query: z.string().min(3),
  /** URL exacta opcional de Wikimedia Commons (prioritaria sobre query). */
  exactUrl: z.string().url().optional(),
  /** Crédito documental conocido o completado por fetch-assets.ts en credits.json. */
  creditAuthor: z.string().optional(),
  creditLicense: z.string().optional(),
  kenBurns: z.enum(['zoom_in', 'zoom_out', 'pan_left', 'pan_right']).default('zoom_in'),
});

export const VeoVideoSceneSchema = BaseSceneSchema.extend({
  type: z.literal('veo_video'),
  /** Prompt cinematográfico sobrio en inglés para Vertex AI Veo (9:16). */
  prompt: z.string().min(20),
  aspectRatio: z.literal('9:16').default('9:16'),
  /**
   * Ranura manual prioritaria para Google Flow:
   * Si existe `episodes/<slug>/flow_overrides/<flowOverrideFile>`, el motor lo usa
   * automáticamente sin llamar a la API de Veo.
   */
  flowOverrideFile: z.string().regex(/^scene_\d{2}\.mp4$/),
});

export const TextCardSceneSchema = BaseSceneSchema.extend({
  type: z.literal('text_card'),
  kicker: z.string().min(2),
  headline: z.string().min(5),
  quote: z.string().min(10),
  sourceNote: z.string().optional(),
});

export const SceneSchema = z.discriminatedUnion('type', [
  Map3DSceneSchema,
  WikimediaPhotoSceneSchema,
  VeoVideoSceneSchema,
  TextCardSceneSchema,
]);

export const EpisodeSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/, 'Slug en minúsculas con guiones'),
  title: z.string().min(5),
  subtitle: z.string().min(5),
  collection: z.literal('TGP Shorts').default('TGP Shorts'),
  era: z.string().min(3),
  region: z.string().min(3),
  relatedEssayHref: z.string().optional(),
  subtitleTimingMode: z.enum(['proportional_per_scene', 'google_stt']).default('proportional_per_scene'),
  theme: z
    .object({
      bgHex: z.string().default('#121413'),
      accentHex: z.string().default('#C88A4B'),
      textHex: z.string().default('#EFEBE3'),
      serifFont: z.string().default('Literata'),
      sansFont: z.string().default('Plus Jakarta Sans'),
    })
    .default({}),
  outro: z
    .object({
      durationSec: z.number().min(1.5).max(4).default(2),
      tagline: z.string().default('THE GREAT PUZZLE PROJECT · HEMEROTECA'),
      cta: z.string().default('Explorá el archivo completo en thegreatpuzzleproject.com'),
    })
    .default({}),
  scenes: z.array(SceneSchema).min(3).max(10),
});

export type Episode = z.infer<typeof EpisodeSchema>;
export type EpisodeScene = z.infer<typeof SceneSchema>;
export type Map3DScene = z.infer<typeof Map3DSceneSchema>;
export type WikimediaPhotoScene = z.infer<typeof WikimediaPhotoSceneSchema>;
export type VeoVideoScene = z.infer<typeof VeoVideoSceneSchema>;
export type TextCardScene = z.infer<typeof TextCardSceneSchema>;
