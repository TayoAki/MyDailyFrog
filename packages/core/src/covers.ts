import type { Prim } from './prims';
import type { Cover, CoverArt } from './types';

export const COVER_W = 210;
export const COVER_H = 264;

export interface CoverStyle {
  art: CoverArt;
  background: string;
  shape: string;
  ink: string;
  dot: string;
}

export const COVERS: CoverStyle[] = [
  { art: 'petals', background: '#184e3c', shape: '#b8e68a', ink: '#fff5da', dot: '#ffca61' },
  { art: 'rays', background: '#ff9274', shape: '#852f27', ink: '#572318', dot: '#572318' },
  { art: 'waves', background: '#b8d7ff', shape: '#315a9a', ink: '#203c6e', dot: '#203c6e' },
  { art: 'spiral', background: '#d6c5fe', shape: '#6546ad', ink: '#392569', dot: '#392569' },
  { art: 'beads', background: '#ffe29b', shape: '#f98648', ink: '#763d1d', dot: '#763d1d' },
];

export function coverStyle(cover: Cover): CoverStyle {
  return COVERS.find((c) => c.art === cover.art) ?? COVERS[0]!;
}

export function defaultCover(index = 0): Cover {
  const art = COVERS[((index % 5) + 5) % 5]!.art;
  // Steep waves would run through the title.
  return { art, turn: art === 'waves' ? 14 + (index % 3) * 3 : (index * 7) % 360 };
}

function piece(style: CoverStyle, j: number): Prim {
  const turn = (degrees: number, prim: Prim): Prim => ({ t: 'group', rot: degrees, children: [prim] });
  switch (style.art) {
    case 'petals':
      return turn(30 * j, { t: 'ellipse', cx: 0, cy: -47, rx: 17, ry: 53, fill: style.shape });
    case 'rays':
      return turn(30 * j, { t: 'rect', x: -15, y: -108, w: 30, h: 80, fill: style.shape });
    case 'waves':
      return { t: 'path', d: `M-150 ${j * 15 - 65}q75 -50 150 0t150 0`, stroke: style.shape, sw: 8, butt: true };
    case 'spiral':
      return turn(15 * j, { t: 'ellipse', cx: 0, cy: 0, rx: 38, ry: 102, stroke: style.shape, sw: 2 });
    case 'beads':
      return turn(30 * j, { t: 'ellipse', cx: 0, cy: -66, rx: 25, ry: 25, fill: style.shape });
  }
}

/** Artwork for a COVER_W × COVER_H cover, without the title. Clip it to the cover. */
export function coverPrims(cover: Cover): Prim[] {
  const style = coverStyle(cover);
  const prims: Prim[] = [{ t: 'rect', x: 0, y: 0, w: COVER_W, h: COVER_H, fill: style.background }];
  if (cover.image) {
    prims.push({ t: 'image', x: 0, y: 0, w: COVER_W, h: COVER_H, src: cover.image });
  } else {
    prims.push({
      t: 'group',
      tx: 96,
      ty: 210,
      rot: cover.turn,
      children: [...Array.from({ length: 12 }, (_, j) => piece(style, j)), { t: 'ellipse', cx: 0, cy: 0, rx: 24, ry: 24, fill: style.dot }],
    });
  }
  prims.push(
    { t: 'rect', x: 9, y: 0, w: 5, h: COVER_H, fill: 'rgba(0,0,0,0.13)' },
    { t: 'rect', x: 15, y: 0, w: 2, h: COVER_H, fill: 'rgba(255,255,255,0.27)' },
    { t: 'rect', x: 188, y: 0, w: 8, h: COVER_H, fill: 'rgba(0,0,0,0.2)' },
  );
  return prims;
}
