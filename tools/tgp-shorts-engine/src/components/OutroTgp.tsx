import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import type { Episode } from '../schema/episode';

interface Props {
  episode: Episode;
}

export const OutroTgp: React.FC<Props> = ({ episode }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: 'clamp' });
  const { bgHex, accentHex, textHex } = episode.theme;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: bgHex,
        backgroundImage: `radial-gradient(circle at 50% 45%, ${accentHex}20 0%, ${bgHex} 68%)`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 96,
        textAlign: 'center',
        opacity,
      }}
    >
      <div
        style={{
          width: 90,
          height: 2,
          backgroundColor: accentHex,
          marginBottom: 34,
        }}
      />
      <div
        style={{
          fontFamily: 'ui-monospace, monospace',
          fontSize: 24,
          letterSpacing: '0.26em',
          textTransform: 'uppercase',
          color: accentHex,
          marginBottom: 22,
        }}
      >
        {episode.outro.tagline}
      </div>
      <div
        style={{
          fontFamily: "'Literata', Georgia, serif",
          fontSize: 54,
          fontWeight: 700,
          color: textHex,
          lineHeight: 1.15,
          marginBottom: 24,
        }}
      >
        {episode.title}
      </div>
      <div
        style={{
          fontFamily: "'Inter', system-ui, sans-serif",
          fontSize: 28,
          color: 'rgba(239, 235, 227, 0.72)',
          maxWidth: 760,
          lineHeight: 1.4,
        }}
      >
        {episode.outro.cta}
      </div>
    </AbsoluteFill>
  );
};
