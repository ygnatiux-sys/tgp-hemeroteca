import React from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import type { RuntimeSubtitleBlock } from '../types/runtime';

interface Props {
  blocks: RuntimeSubtitleBlock[];
  accentHex: string;
  textHex: string;
}

export const SubtitleOverlay: React.FC<Props> = ({ blocks, accentHex, textHex }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;

  const active = blocks.find((b) => currentSec >= b.startSec && currentSec <= b.endSec);
  if (!active) return null;

  const localStartFrame = active.startSec * fps;
  const localEndFrame = active.endSec * fps;
  const opacity = interpolate(
    frame,
    [localStartFrame, localStartFrame + 4, Math.max(localStartFrame + 5, localEndFrame - 3), localEndFrame],
    [0, 1, 1, 0.85],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  const translateY = interpolate(frame, [localStartFrame, localStartFrame + 5], [10, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        position: 'absolute',
        left: 72,
        right: 72,
        bottom: 240,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 30,
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div
        style={{
          backgroundColor: 'rgba(18, 20, 19, 0.82)',
          border: `1px solid ${accentHex}55`,
          borderRadius: 14,
          padding: '18px 30px',
          maxWidth: '92%',
          textAlign: 'center',
          boxShadow: '0 14px 40px rgba(0,0,0,0.55)',
        }}
      >
        <span
          style={{
            fontFamily: "'Inter', 'Plus Jakarta Sans', system-ui, sans-serif",
            fontSize: 44,
            fontWeight: 600,
            lineHeight: 1.24,
            letterSpacing: '-0.01em',
            color: textHex,
          }}
        >
          {active.text}
        </span>
      </div>
    </div>
  );
};
