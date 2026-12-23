import { coverPrims, coverStyle, COVER_H, COVER_W, type Cover as CoverData } from '@frog/core';
import { memo, useMemo } from 'react';
import { View } from 'react-native';
import { T } from '@/ui/Text';
import { Svg } from '@/ui/tags';
import { Prims, type ImageSource } from './Prims';

const NONE: ImageSource = () => null;

/** A notebook cover at any size. Text and corners scale with it. */
export const Cover = memo(function Cover({ cover, title, width = COVER_W, image = NONE, pages = true }: { cover: CoverData; title?: string; width?: number; image?: ImageSource; pages?: boolean }) {
  const s = width / COVER_W;
  const height = COVER_H * s;
  const prims = useMemo(() => coverPrims(cover), [cover]);
  return (
    <View style={{ width, height: height + (pages ? 7 * s : 0) }}>
      {pages ? (
        <>
          <View style={{ position: 'absolute', left: s, top: 7 * s, width, height, borderRadius: 12 * s, backgroundColor: '#d3d1c4' }} />
          <View style={{ position: 'absolute', left: s, top: 4 * s, width, height, borderRadius: 12 * s, backgroundColor: '#ffffff' }} />
        </>
      ) : null}
      <View style={{ width, height, borderRadius: 12 * s, overflow: 'hidden', backgroundColor: coverStyle(cover).background }}>
        <Svg width={width} height={height} viewBox={`0 0 ${COVER_W} ${COVER_H}`}>
          <Prims prims={prims} image={image} />
        </Svg>
        {title ? (
          <View style={{ position: 'absolute', left: 28 * s, top: 21 * s, right: 30 * s }}>
            <T
              font="serif"
              bold
              size={28 * s}
              line={31 * s}
              color={cover.image ? '#ffffff' : coverStyle(cover).ink}
              numberOfLines={4}
              maxFontSizeMultiplier={1}
              selectable={false}
              // Android cuts off what hangs below the last line, such as the tail of a y, unless there is room for it.
              style={[{ paddingBottom: 6 * s }, cover.image ? { textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } } : null]}>
              {title}
            </T>
          </View>
        ) : null}
      </View>
    </View>
  );
});
