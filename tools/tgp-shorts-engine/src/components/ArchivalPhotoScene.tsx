import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import type { WikimediaPhotoScene } from '../schema/episode';

interface Props {
  scene: WikimediaPhotoScene;
  mediaPublicPath: string | null;
  creditLabel: string | null;
  bgHex: string;
  accentHex: string;
  textHex: string;
}

export const ArchivalPhotoScene: React.FC<Props> = ({
  scene,
  mediaPublicPath,
  creditLabel,
  bgHex,
  accentHex,
  textHex,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const progress = durationInFrames > 1 ? frame / (durationInFrames - 1) : 1;

  let scale = 1.06;
  let tx = 0;

  if (scene.kenBurns === 'zoom_in') {
    scale = interpolate(progress, [0, 1], [1.02, 1.13]);
  } else if (scene.kenBurns === 'zoom_out') {
    scale = interpolate(progress, [0, 1], [1.14, 1.03]);
  } else if (scene.kenBurns === 'pan_left') {
    scale = 1.12;
    tx = interpolate(progress, [0, 1], [32, -32]);
  } else if (scene.kenBurns === 'pan_right') {
    scale = 1.12;
    tx = interpolate(progress, [0, 1], [-32, 32]);
  }

  return (
    <AbsoluteFill style={{ backgroundColor: bgHex, overflow: 'hidden' }}>
      {mediaPublicPath ? (
        <Img
          src={staticFile(mediaPublicPath)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: `scale(${scale}) translateX(${tx}px)`,
            filter: 'contrast(1.04) saturate(0.92)',
          }}
        />
      ) : (
        <AbsoluteFill
          style={{
            background: `radial-gradient(circle at 50% 35%, #232624 0%, ${bgHex} 75%)`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 80,
            textAlign: 'center',
          }}
        >
          <div
            style={{
              fontFamily: 'ui-monospace, monospace',
              fontSize: 22,
              letterSpacing: '0.2em',
              color: accentHex,
              textTransform: 'uppercase',
              marginBottom: 20,
            }}
          >
            ARCHIVO WIKIMEDIA · PREVIEW SIN CACHÉ ($0)
          </div>
          <div
            style={{
              fontFamily: "'Literata', Georgia, serif",
              fontSize: 42,
              color: textHex,
              lineHeight: 1.3,
              maxWidth: 820,
            }}
          >
            “{scene.query}”
          </div>
          <div
            style={{
              marginTop: 22,
              fontFamily: 'ui-monospace, monospace',
              fontSize: 20,
              color: '#9CA3AF',
            }}
          >
            Ken Burns: {scene.kenBurns} · Corré npm run fetch para descargar HD gratis
          </div>
        </AbsoluteFill>
      )}

      {/* Viñeta oscura suave inferior para legibilidad de subtítulos */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(180deg, rgba(18,20,19,0.52) 0%, rgba(18,20,19,0) 24%, rgba(18,20,19,0.08) 56%, rgba(18,20,19,0.88) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Crédito documental discreto en esquina inferior derecha */}
      <div
        style={{
          position: 'absolute',
          right: 44,
          bottom: 58,
          zIndex: 25,
          fontFamily: 'ui-monospace, monospace',
          fontSize: 18,
          letterSpacing: '0.06em',
          color: 'rgba(239, 235, 227, 0.62)',
          backgroundColor: 'rgba(18, 20, 19, 0.55)',
          padding: '6px 12px',
          borderRadius: 6,
        }}
      >
        {creditLabel || `Archivo: ${scene.creditAuthor || 'Wikimedia Commons'} (${scene.creditLicense || 'CC BY-SA'})`}
      </div>
    </AbsoluteFill>
  );
};
