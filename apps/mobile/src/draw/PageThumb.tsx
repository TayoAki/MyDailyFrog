import { byPaintOrder, contentColumn, PAGE_W, templatePrims, type PageElement } from '@frog/core';
import { memo, useMemo } from 'react';
import { View } from 'react-native';
import { Svg } from '@/ui/tags';
import { Prims, type ImageSource } from './Prims';
import { primsOf } from './primsOf';

const NONE: PageElement[] = [];

/** The top of a page, small. Shows the writing column, because full pages would be unreadable at this size. */
export const PageThumb = memo(function PageThumb({ template, elements = NONE, width, height, image, whole }: { template: string; elements?: PageElement[]; width: number; height: number; image: ImageSource; whole?: boolean }) {
  const prims = useMemo(() => [...elements].sort(byPaintOrder).flatMap(primsOf), [elements]);
  const paper = useMemo(() => templatePrims(template), [template]);
  const column = contentColumn(template);
  // A little of the margin on both sides of the writing.
  const span = whole ? PAGE_W : Math.min(PAGE_W, column.w + 56);
  const x = whole ? 0 : Math.max(0, Math.min(PAGE_W - span, column.x - 28));
  return (
    <View style={{ width, height, backgroundColor: '#ffffff', overflow: 'hidden' }} pointerEvents="none">
      <Svg width={width} height={height} viewBox={`${x} 0 ${span} ${(span * height) / width}`} preserveAspectRatio="xMidYMin slice">
        <Prims prims={paper} image={image} />
        <Prims prims={prims} image={image} />
      </Svg>
    </View>
  );
});
