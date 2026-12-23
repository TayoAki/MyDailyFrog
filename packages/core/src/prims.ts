import type { FontName, Weight } from './types';

/**
 * Drawing instructions. Pages, templates and covers are turned into these once,
 * and each renderer (browser SVG, native SVG, Skia, PNG, PDF) only has to know
 * how to paint this short list.
 */
export type Prim =
  | { t: 'rect'; x: number; y: number; w: number; h: number; r?: number; fill?: string; stroke?: string; sw?: number; dash?: number[]; shadow?: boolean }
  | { t: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill?: string; stroke?: string; sw?: number }
  | { t: 'path'; d: string; fill?: string; stroke?: string; sw?: number; dash?: number[]; multiply?: boolean; butt?: boolean }
  /** `y` is the baseline. With `w`, the words are squeezed or stretched to exactly that width. */
  | { t: 'text'; x: number; y: number; text: string; font: FontName; weight: Weight; size: number; fill: string; anchor?: 'start' | 'middle' | 'end'; spacing?: number; w?: number }
  | { t: 'image'; x: number; y: number; w: number; h: number; src: string }
  | { t: 'group'; children: Prim[]; tx?: number; ty?: number; rot?: number; cx?: number; cy?: number; sx?: number; sy?: number };

type Outlined = Extract<Prim, { t: 'path' | 'rect' | 'ellipse' }>;

/** The edge of a shape as a path, always clockwise: edges in different directions would cut holes into each other. */
function edge(p: Outlined): string {
  if (p.t === 'path') return p.d;
  if (p.t === 'ellipse') return `M${p.cx - p.rx} ${p.cy}a${p.rx} ${p.ry} 0 1 1 ${2 * p.rx} 0a${p.rx} ${p.ry} 0 1 1 ${-2 * p.rx} 0z`;
  const r = Math.min(p.r ?? 0, p.w / 2, p.h / 2);
  const [w, h, corner] = [p.w - 2 * r, p.h - 2 * r, `a${r} ${r} 0 0 1 `];
  return `M${p.x + r} ${p.y}h${w}${corner}${r} ${r}v${h}${corner}${-r} ${r}h${-w}${corner}${-r} ${-r}v${-h}${corner}${r} ${-r}z`;
}

const SOLID = /^#([\da-f]{3}|[\da-f]{6})$/i;

/** How a shape is painted. Null when painting it together with another one would not look the same. */
function look(p: Prim): string | null {
  if (p.t !== 'path' && p.t !== 'rect' && p.t !== 'ellipse') return null;
  if (('dash' in p && p.dash) || ('shadow' in p && p.shadow) || ('multiply' in p && p.multiply)) return null;
  if (p.fill) return SOLID.test(p.fill) && !p.stroke ? p.fill : null;
  return p.stroke && p.sw && SOLID.test(p.stroke) ? `${p.stroke} ${p.sw} ${p.t === 'path' && p.butt}` : null;
}

/** Makes one shape of neighbors that look the same. A page full of handwriting becomes a few shapes instead of a thousand. */
export function joinPaths(prims: Prim[]): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i < prims.length; ) {
    const start = i++;
    const first = prims[start]!;
    const same = look(first);
    while (same && i < prims.length && look(prims[i]!) === same) i++;
    if (i - start === 1) out.push(first);
    else {
      const { fill, stroke, sw } = first as Outlined;
      const run = prims.slice(start, i) as Outlined[];
      out.push({ t: 'path', d: run.map(edge).join(''), fill, stroke, sw, butt: first.t === 'path' ? first.butt : undefined });
    }
  }
  return out;
}
