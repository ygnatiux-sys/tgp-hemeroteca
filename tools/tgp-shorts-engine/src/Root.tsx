import React from 'react';
import { Composition } from 'remotion';
import { TgpShort } from './TgpShort';
import { SHORT_FPS, SHORT_HEIGHT, SHORT_WIDTH } from './schema/constants';
import activeBundle from './active-props.generated.json';
import type { TgpShortProps } from './types/runtime';

const bundle = activeBundle as unknown as {
  props: TgpShortProps;
  totalFrames: number;
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="TgpShort"
        component={TgpShort as unknown as React.FC<Record<string, unknown>>}
        durationInFrames={bundle.totalFrames}
        fps={SHORT_FPS}
        width={SHORT_WIDTH}
        height={SHORT_HEIGHT}
        defaultProps={bundle.props as unknown as Record<string, unknown>}
      />
    </>
  );
};
