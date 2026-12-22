import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import type { TextCardScene as TextCardSceneType } from '../schema/episode';

interface Props {
  scene: TextCardSceneType;
  bgHex: string;
  accentHex: string;
  textHex: string;
}

export const TextCardScene: React.FC<Props> = ({ scene, bgHex, accentHex, textHex }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });
  const slideY = interpolate(frame, [0, 14], [24, 0], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: bgHex,
        backgroundImage: `radial-gradient(ellipse 80% 55% at 50% 35%, ${accentHex}1A 0%, ${bgHex} 72%)`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '140px 88px 420px',
      }}
    >
      <div style={{ opacity, transform: `translateY(${slideY}px)` }}>
        <div
          style={{
            width: 72,
            height: 3,
            backgroundColor: accentHex,
            marginBottom: 28,
          }}
        />
        <div
          style={{
            fontFamily: 'ui-monospace, monospace',
            fontSize: 22,
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: accentHex,
            marginBottom: 26,
          }}
        >
          {scene.kicker}
        </div>
        <h2
          style={{
            fontFamily: "'Literata', Georgia, serif",
            fontSize: 72,
            fontWeight: 700,
            lineHeight: 1.08,
            color: textHex,
            margin: '0 0 36px 0',
          }}
        >
          {scene.headline}
        </h2>
        <p
          style={{
            fontFamily: "'Literata', Georgia, serif",
            fontStyle: 'italic',
            fontSize: 38,
            lineHeight: 1.42,
            color: 'rgba(239, 235, 227, 0.86)',
            margin: 0,
            borderLeft: `3px solid ${accentHex}88`,
            paddingLeft: 28,
          }}
        >
          “{scene.quote}”
        </p>
        {scene.sourceNote && (
          <div
            style={{
              marginTop: 32,
              fontFamily: 'ui-monospace, monospace',
              fontSize: 20,
              color: 'rgba(239, 235, 227, 0.55)',
              letterSpacing: '0.04em',
            }}
          >
            Fuente: {scene.sourceNote}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
