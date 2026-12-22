/**
 * tools/tgp-shorts-engine/src/types/runtime.ts
 * Tipos de runtime compartidos entre preview/render y el componente TgpShort.
 */

import type { Episode } from '../schema/episode';

export interface RuntimeSubtitleBlock {
  index: number;
  text: string;
  startSec: number;
  endSec: number;
}

export interface RuntimeSceneAsset {
  sceneId: string;
  durationSec: number;
  audioPublicPath: string | null;
  mediaPublicPath: string | null;
  mediaSource: 'cache' | 'flow_override' | 'placeholder';
  creditLabel: string | null;
  subtitles: RuntimeSubtitleBlock[];
}

export interface TgpShortProps {
  episode: Episode;
  assetsByScene: Record<string, RuntimeSceneAsset>;
}
