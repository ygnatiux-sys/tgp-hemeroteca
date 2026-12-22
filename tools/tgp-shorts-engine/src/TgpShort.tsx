/**
 * tools/tgp-shorts-engine/src/TgpShort.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Plantilla vertical reutilizable 9:16 (1080×1920, 30 fps) de TGP Shorts.
 * 100% agnóstica al tema: consume cualquier `episode.json` y sus activos cacheados.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ArchivalPhotoScene } from './components/ArchivalPhotoScene';
import { Map3DScene, VideoScene } from './components/VideoScene';
import { TextCardScene } from './components/TextCardScene';
import { SubtitleOverlay } from './components/SubtitleOverlay';
import { OutroTgp } from './components/OutroTgp';
import type { TgpShortProps } from './types/runtime';

const CROSSFADE_DEFAULT = 8;

const SceneFadeWrapper: React.FC<{
  fadeInFrames: number;
  fadeOutFrames: number;
  durationInFrames: number;
  children: React.ReactNode;
}> = ({ fadeInFrames, fadeOutFrames, durationInFrames, children }) => {
  const frame = useCurrentFrame();
  const inOpacity =
    fadeInFrames > 0
      ? interpolate(frame, [0, fadeInFrames], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
      : 1;
  const outOpacity =
    fadeOutFrames > 0
      ? interpolate(
          frame,
          [Math.max(0, durationInFrames - fadeOutFrames), durationInFrames],
          [1, 0],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
        )
      : 1;

  return <AbsoluteFill style={{ opacity: Math.min(inOpacity, outOpacity) }}>{children}</AbsoluteFill>;
};

export const TgpShort: React.FC<TgpShortProps> = ({ episode, assetsByScene }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const { bgHex, accentHex, textHex } = episode.theme;

  // Calcular timeline secuencial SIN superposición de audio (cada escena arranca al terminar la anterior)
  let cursor = 0;
  const timeline = episode.scenes.map((scene) => {
    const asset = assetsByScene[scene.id];
    const durSec = asset?.durationSec || scene.targetDurationSec;
    const durFrames = Math.max(fps * 2, Math.round(durSec * fps));
    const from = cursor;
    cursor = from + durFrames;
    return { scene, asset, from, durFrames, overlap: 0 };
  });

  const outroFrames = Math.max(fps, Math.round((episode.outro.durationSec || 2) * fps));
  const outroFrom = cursor;
  const progressPct = durationInFrames > 1 ? Math.min(100, (frame / (durationInFrames - 1)) * 100) : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: bgHex }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Literata:ital,wght@0,600;0,700;1,500&display=swap');
      `}</style>

      {/* Cama sonora mineral/suspenso generada con FFmpeg ($0) — volumen bajo con fade-in/out */}
      <Audio
        src={staticFile('audio/tgp-drone-paracas.wav')}
        loop
        volume={(f) =>
          interpolate(
            f,
            [0, fps * 1.5, Math.max(fps * 2, durationInFrames - fps * 2), durationInFrames],
            [0, 0.14, 0.14, 0],
            { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
          )
        }
      />

      {timeline.map(({ scene, asset, from, durFrames, overlap }, idx) => (
        <Sequence key={scene.id} from={from} durationInFrames={durFrames} name={scene.id}>
          <SceneFadeWrapper
            fadeInFrames={idx === 0 ? 6 : overlap}
            fadeOutFrames={CROSSFADE_DEFAULT}
            durationInFrames={durFrames}
          >
            {scene.type === 'map_3d' && (
              <Map3DScene
                scene={scene}
                mediaPublicPath={asset?.mediaPublicPath || null}
                bgHex={bgHex}
                accentHex={accentHex}
                textHex={textHex}
              />
            )}

            {scene.type === 'veo_video' && (
              <VideoScene
                scene={scene}
                mediaPublicPath={asset?.mediaPublicPath || null}
                bgHex={bgHex}
                accentHex={accentHex}
                textHex={textHex}
              />
            )}

            {scene.type === 'wikimedia_photo' && (
              <ArchivalPhotoScene
                scene={scene}
                mediaPublicPath={asset?.mediaPublicPath || null}
                creditLabel={asset?.creditLabel || null}
                bgHex={bgHex}
                accentHex={accentHex}
                textHex={textHex}
              />
            )}

            {scene.type === 'text_card' && (
              <TextCardScene
                scene={scene}
                bgHex={bgHex}
                accentHex={accentHex}
                textHex={textHex}
              />
            )}

            {/* Etiqueta discreta superior de localización/tema */}
            {scene.locationTag && (
              <div
                style={{
                  position: 'absolute',
                  top: 76,
                  left: 52,
                  zIndex: 25,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 12,
                  backgroundColor: 'rgba(18, 20, 19, 0.72)',
                  border: `1px solid ${accentHex}44`,
                  borderRadius: 999,
                  padding: '10px 22px',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    backgroundColor: accentHex,
                  }}
                />
                <span
                  style={{
                    fontFamily: 'ui-monospace, monospace',
                    fontSize: 19,
                    fontWeight: 600,
                    letterSpacing: '0.16em',
                    color: textHex,
                    textTransform: 'uppercase',
                  }}
                >
                  {scene.locationTag}
                </span>
              </div>
            )}

            {/* Subtítulos sincronizados escena por escena */}
            <SubtitleOverlay
              blocks={asset?.subtitles || []}
              accentHex={accentHex}
              textHex={textHex}
            />

            {/* Pista de audio IVC de la escena (si existe en caché) */}
            {asset?.audioPublicPath && <Audio src={staticFile(asset.audioPublicPath)} />}
          </SceneFadeWrapper>
        </Sequence>
      ))}

      {/* Placa de cierre reutilizable de 2 segundos */}
      <Sequence from={outroFrom} durationInFrames={outroFrames} name="outro_tgp">
        <SceneFadeWrapper fadeInFrames={CROSSFADE_DEFAULT} fadeOutFrames={0} durationInFrames={outroFrames}>
          <OutroTgp episode={episode} />
        </SceneFadeWrapper>
      </Sequence>

      {/* Barra de progreso superior minimalista */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 5,
          backgroundColor: 'rgba(239, 235, 227, 0.14)',
          zIndex: 40,
        }}
      >
        <div
          style={{
            width: `${progressPct}%`,
            height: '100%',
            backgroundColor: accentHex,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
