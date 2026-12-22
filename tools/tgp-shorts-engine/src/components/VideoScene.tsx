import React from 'react';
import { AbsoluteFill, OffthreadVideo, staticFile } from 'remotion';
import type { Map3DScene as Map3DSceneType, VeoVideoScene } from '../schema/episode';

interface VideoSceneProps {
  scene: Map3DSceneType | VeoVideoScene;
  mediaPublicPath: string | null;
  bgHex: string;
  accentHex: string;
  textHex: string;
}

export const VideoScene: React.FC<VideoSceneProps> = ({
  scene,
  mediaPublicPath,
  bgHex,
  accentHex,
  textHex,
}) => {
  const isMap = scene.type === 'map_3d';

  return (
    <AbsoluteFill style={{ backgroundColor: bgHex, overflow: 'hidden' }}>
      {mediaPublicPath ? (
        <OffthreadVideo
          src={staticFile(mediaPublicPath)}
          muted
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      ) : (
        <AbsoluteFill
          style={{
            background: isMap
              ? `radial-gradient(circle at 50% 38%, #1d2724 0%, ${bgHex} 78%)`
              : `radial-gradient(circle at 50% 38%, #261f19 0%, ${bgHex} 78%)`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 84,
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
              marginBottom: 22,
            }}
          >
            {isMap ? 'MAPA SATELITAL 3D · PREVIEW SIN CACHÉ ($0)' : 'RANURA FLOW / VEO · CANDADO ACTIVO ($0)'}
          </div>
          <div
            style={{
              fontFamily: "'Literata', Georgia, serif",
              fontSize: 40,
              color: textHex,
              lineHeight: 1.32,
              maxWidth: 840,
            }}
          >
            {isMap
              ? `Vuelo CesiumJS → ${scene.coordinates.lat.toFixed(3)}, ${scene.coordinates.lng.toFixed(3)}`
              : `Soltá tu clip manual en flow_overrides/${scene.flowOverrideFile}`}
          </div>
          <div
            style={{
              marginTop: 24,
              fontFamily: 'ui-monospace, monospace',
              fontSize: 19,
              color: '#A69F92',
              maxWidth: 800,
              lineHeight: 1.5,
            }}
          >
            {isMap
              ? `Altitud: ${scene.camera.startAltitudeMeters}m → ${scene.camera.endAltitudeMeters}m · allTilesLoaded · 30 fps`
              : 'O autorizá Vertex AI Veo explícitamente con --allow-veo'}
          </div>
        </AbsoluteFill>
      )}

      {/* Viñeta oscura suave en el tercio inferior para lectura perfecta de subtítulos */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(180deg, rgba(18,20,19,0.48) 0%, rgba(18,20,19,0) 22%, rgba(18,20,19,0.06) 58%, rgba(18,20,19,0.88) 100%)',
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};

export const Map3DScene: React.FC<{
  scene: Map3DSceneType;
  mediaPublicPath: string | null;
  bgHex: string;
  accentHex: string;
  textHex: string;
}> = (props) => <VideoScene {...props} />;
