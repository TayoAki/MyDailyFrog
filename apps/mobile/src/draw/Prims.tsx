import { groupTransform, joinPaths, type Prim } from '@frog/core';
import { memo, useMemo } from 'react';
import { family } from '@/lib/family';
import { Ellipse, G, imageHref, multiply, Path, Rect, SvgImage, SvgText } from '@/ui/tags';

export type ImageSource = (id: string) => string | null;

interface Paint {
  fill?: string;
  stroke?: string;
  sw?: number;
  dash?: number[];
  butt?: boolean;
}

const paint = (p: Paint) => ({
  fill: p.fill ?? 'none',
  ...(p.stroke && p.sw
    ? { stroke: p.stroke, strokeWidth: p.sw, strokeLinecap: p.butt ? ('butt' as const) : ('round' as const), strokeLinejoin: 'round' as const, strokeDasharray: p.dash?.join(' ') }
    : null),
});

function One({ p, image }: { p: Prim; image: ImageSource }) {
  switch (p.t) {
    case 'rect':
      return (
        <>
          {p.shadow ? <Rect x={p.x} y={p.y + 5} width={p.w} height={p.h} rx={p.r} fill="#193a30" fillOpacity={0.1} /> : null}
          <Rect x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r} {...paint(p)} />
        </>
      );
    case 'ellipse':
      return <Ellipse cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} {...paint(p)} />;
    case 'path':
      return <Path d={p.d} {...paint(p)} {...(p.multiply ? multiply : null)} />;
    case 'text':
      return (
        <SvgText
          x={p.x}
          y={p.y}
          fontFamily={`${family(p.font, p.weight)}, DMSans_400Regular, sans-serif`}
          fontSize={p.size}
          fill={p.fill}
          textAnchor={p.anchor}
          letterSpacing={p.spacing}
          {...(p.w ? { textLength: p.w, lengthAdjust: 'spacingAndGlyphs' as const } : null)}>
          {p.text}
        </SvgText>
      );
    case 'image': {
      const uri = image(p.src);
      return uri ? <SvgImage x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="none" href={imageHref(uri)} /> : null;
    }
    case 'group':
      return (
        <G transform={groupTransform(p) || undefined}>
          <Prims prims={p.children} image={image} />
        </G>
      );
  }
}

/** Paints the shared drawing instructions as SVG elements. On phones each of them is a view of its own, so few are better. */
export const Prims = memo(function Prims({ prims, image }: { prims: Prim[]; image: ImageSource }) {
  const joined = useMemo(() => joinPaths(prims), [prims]);
  return joined.map((p, i) => <One key={i} p={p} image={image} />);
});
