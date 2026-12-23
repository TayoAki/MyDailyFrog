import { contains, fitSticky, fitText, PAGE_H, PAGE_W, rotatedBounds, round1, scaleElement, selectionBounds, type Box, type PageElement, type Point, type ShapeElement, type ShapeKind, type TextElement } from '@frog/core';

export type Handle = 'nw' | 'ne' | 'se' | 'sw' | 'e' | 'w' | 'start' | 'end';

export interface HandleAt extends Point {
  id: Handle;
}

/** How far the outline of a selection keeps from it, in screen units. */
export const OUTLINE = 6;

const isLine = (el: PageElement): el is ShapeElement => el.type === 'shape' && (el.shape === 'line' || el.shape === 'arrow');

/** Where a selection can be taken hold of, `pad` away from it. Lines are changed by their ends. */
export function handlesOf(elements: PageElement[], pad = 0): HandleAt[] {
  const only = elements.length === 1 ? elements[0]! : null;
  if (only && isLine(only) && !only.rot) {
    const x = [only.x, only.x + only.w];
    const y = [only.y, only.y + only.h];
    const fx = only.flipX ? 1 : 0;
    const fy = only.flipY ? 1 : 0;
    return [
      { id: 'start', x: x[fx]!, y: y[fy]! },
      { id: 'end', x: x[1 - fx]!, y: y[1 - fy]! },
    ];
  }
  const box = selectionBounds(elements);
  if (!box) return [];
  const [left, top, right, bottom] = [box.x - pad, box.y - pad, box.x + box.w + pad, box.y + box.h + pad];
  const corners: HandleAt[] = [
    { id: 'nw', x: left, y: top },
    { id: 'ne', x: right, y: top },
    { id: 'se', x: right, y: bottom },
    { id: 'sw', x: left, y: bottom },
  ];
  if (only?.type !== 'text') return corners;
  return [...corners, { id: 'e', x: right, y: box.y + box.h / 2 }, { id: 'w', x: left, y: box.y + box.h / 2 }];
}

/** The handle under a press. `reach` and `pad` are in page units. */
export function handleAt(elements: PageElement[], p: Point, reach: number, pad = 0): Handle | null {
  const box = selectionBounds(elements);
  if (!box) return null;
  const lineEnds = elements.length === 1 && isLine(elements[0]!);
  let best: Handle | null = null;
  let nearest = Infinity;
  for (const h of handlesOf(elements, pad)) {
    // Inside a small selection the handles must leave room to drag it.
    const limit = contains(box, p) && !lineEnds ? Math.min(reach, Math.max(box.w, box.h) * 0.22) : reach;
    const d = Math.hypot(p.x - h.x, p.y - h.y);
    if (d <= limit && d < nearest) {
      nearest = d;
      best = h.id;
    }
  }
  return best;
}

/** Notes and shapes can be stretched. Everything else keeps its proportions. */
export function stretches(elements: PageElement[]): boolean {
  const only = elements.length === 1 ? elements[0]! : null;
  return only !== null && (only.type === 'sticky' || only.type === 'shape');
}

function dragged(from: Box, handle: Handle, p: Point, proportional: boolean, least: number): Box {
  const west = handle.includes('w');
  const north = handle.startsWith('n');
  const right = from.x + from.w;
  const bottom = from.y + from.h;
  let w = Math.max(least, west ? right - p.x : p.x - from.x);
  let h = Math.max(least, north ? bottom - p.y : p.y - from.y);
  if (proportional && from.w && from.h) {
    const k = Math.max(w / from.w, h / from.h, least / Math.min(from.w, from.h) / 4);
    w = from.w * k;
    h = from.h * k;
  }
  return { x: west ? right - w : from.x, y: north ? bottom - h : from.y, w, h };
}

/** The elements while one of their handles is dragged to `p`. `shift` swaps between stretching and scaling. */
export function resize(start: PageElement[], from: Box, handle: Handle, p: Point, shift: boolean): PageElement[] {
  const only = start.length === 1 ? start[0]! : null;
  if (only && (handle === 'start' || handle === 'end') && only.type === 'shape') {
    const fixed = handlesOf(start).find((h) => h.id !== handle)!;
    return [{ ...only, ...spanned(only.shape, fixed, p, shift, handle === 'start') }];
  }
  if (only?.type === 'text' && (handle === 'e' || handle === 'w')) {
    const w = Math.max(40, round1(handle === 'e' ? p.x - from.x : from.x + from.w - p.x));
    return [fitText({ ...only, auto: false, w, x: handle === 'w' ? round1(from.x + from.w - w) : only.x })];
  }
  const to = dragged(from, handle, p, stretches(start) === shift, 14);
  return start.map((el) => {
    const next = scaleElement(el, from, to);
    return next.type === 'sticky' ? fitSticky(next) : next;
  });
}

/** Box and direction of a shape dragged from `a` to `b`. `even` makes squares, circles and straight lines. */
export function spanned(shape: ShapeKind, a: Point, b: Point, even: boolean, reversed = false): Pick<ShapeElement, 'x' | 'y' | 'w' | 'h' | 'flipX' | 'flipY'> {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  const line = shape === 'line' || shape === 'arrow';
  if (even && line) {
    const step = Math.PI / 12;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const length = Math.hypot(dx, dy);
    dx = Math.cos(angle) * length;
    dy = Math.sin(angle) * length;
  } else if (even) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx < 0 ? -side : side;
    dy = dy < 0 ? -side : side;
  }
  return {
    x: round1(Math.min(a.x, a.x + dx)),
    y: round1(Math.min(a.y, a.y + dy)),
    w: round1(Math.abs(dx)),
    h: round1(Math.abs(dy)),
    flipX: line ? dx < 0 !== reversed && dx !== 0 : undefined,
    flipY: line ? dy < 0 !== reversed && dy !== 0 : undefined,
  };
}

/** How wide a box may grow with its words before its lines break. */
export const widest = (el: TextElement): number => Math.max(160, PAGE_W - el.x - 24);

/** Fits the box to its words. The side they are aligned to stays where it is, and the last line stays on the paper. */
export function refit(el: TextElement): TextElement {
  const next = fitText(el, widest(el));
  if (el.y + el.h <= PAGE_H && next.y + next.h > PAGE_H) next.y = Math.max(0, PAGE_H - next.h);
  const grown = next.w - el.w;
  if (grown && el.align && el.align !== 'left') next.x = round1(el.x - (el.align === 'center' ? grown / 2 : grown));
  return next;
}

/** The nearest place where all of the box is on the paper. */
export const onPaper = (box: Box): Box => ({ ...box, x: Math.max(0, Math.min(PAGE_W - box.w, box.x)), y: Math.max(0, Math.min(PAGE_H - box.h, box.y)) });

export const boxOf = (el: PageElement): Box => rotatedBounds(el, el.rot);
