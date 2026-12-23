import {
  contains,
  distanceToSegment,
  intersects,
  rotatePoint,
  rotatedBounds,
  round1,
  segmentDistance,
  union,
  type Box,
  type Point,
} from './geometry';
import { linePath, outlinePath, packStroke } from './ink';
import { flattenPath, formatPath, parsePath, transformPath } from './path';
import type { Prim } from './prims';
import { layoutText, measure, textRuns } from './text';
import { colors } from './theme';
import type { Align, FontName, PageElement, ShapeElement, StickyElement, StrokeElement, TextElement, Weight } from './types';

export const STICKY_PAD = 22;

export function byPaintOrder(a: PageElement, b: PageElement): number {
  return a.z - b.z || (a.id < b.id ? -1 : 1);
}

export function textLayout(el: TextElement) {
  return layoutText(el.text, el.w, el.font, el.size, el.weight);
}

/** Keeps a text box as tall as its text, and as wide too while it hugs. */
export function fitText(el: TextElement, maxWidth = el.w): TextElement {
  const box = layoutText(el.text, el.auto ? maxWidth : el.w, el.font, el.size, el.weight);
  const w = el.auto ? Math.ceil(Math.min(maxWidth, Math.max(box.width + 2, el.size))) : el.w;
  return { ...el, w, h: Math.ceil(box.height) };
}

export function stickyLayout(el: StickyElement) {
  return layoutText(el.text, el.w - STICKY_PAD * 2, 'hand', el.size, 400);
}

/** Makes a sticky note taller when its words need the room. */
export function fitSticky(el: StickyElement): StickyElement {
  return { ...el, h: Math.max(el.h, Math.ceil(stickyLayout(el).height + STICKY_PAD * 2 - 8)) };
}

/** Where the cursor stands while someone types, close enough to keep it in sight. */
export function caretBox(el: TextElement | StickyElement, at: number): Box {
  const before = { ...el, text: el.text.slice(0, at) };
  const { lines, lineHeight } = before.type === 'sticky' ? stickyLayout(before) : textLayout(before);
  const [font, weight, pad] = el.type === 'sticky' ? (['hand', 400, STICKY_PAD] as const) : ([el.font, el.weight, 0] as const);
  const used = measure(lines.at(-1)!, font, el.size, weight);
  const align = el.type === 'text' ? el.align : undefined;
  const x = align === 'right' ? el.x + el.w : align === 'center' ? el.x + (el.w + used) / 2 : el.x + pad + used;
  return { x, y: el.y + pad + (lines.length - 1) * lineHeight, w: 2, h: lineHeight };
}

function linePrims(line: string, x: number, y: number, font: FontName, size: number, weight: Weight, fill: string, align: Align = 'left'): Prim[] {
  if (!line) return [];
  const runs = textRuns(line, font, size, weight);
  if (runs.length === 1) {
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : undefined;
    return [{ t: 'text', x, y, text: line, font: runs[0]!.font, weight, size, fill, anchor, w: runs[0]!.w }];
  }
  const width = align === 'left' ? 0 : measure(line, font, size, weight);
  const start = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
  return runs.map((r) => ({ t: 'text', x: start + r.x, y, text: r.text, font: r.font, weight, size, fill, w: r.w }));
}

function linePoints(el: ShapeElement): [Point, Point] {
  const x0 = el.flipX ? el.x + el.w : el.x;
  const x1 = el.flipX ? el.x : el.x + el.w;
  const y0 = el.flipY ? el.y + el.h : el.y;
  const y1 = el.flipY ? el.y : el.y + el.h;
  return [
    { x: x0, y: y0 },
    { x: x1, y: y1 },
  ];
}

function polygon(el: ShapeElement): Point[] {
  const { x, y, w, h } = el;
  switch (el.shape) {
    case 'triangle':
      return [
        { x: x + w / 2, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
    case 'diamond':
      return [
        { x: x + w / 2, y },
        { x: x + w, y: y + h / 2 },
        { x: x + w / 2, y: y + h },
        { x, y: y + h / 2 },
      ];
    case 'star':
      return Array.from({ length: 10 }, (_, i) => {
        const a = (Math.PI * i) / 5 - Math.PI / 2;
        const r = i % 2 ? 0.42 : 1;
        return { x: x + w / 2 + (Math.cos(a) * r * w) / 2, y: y + h / 2 + (Math.sin(a) * r * h) / 2 };
      });
    default:
      return [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
  }
}

function shapePrims(el: ShapeElement): Prim[] {
  const paint = { stroke: el.color, sw: el.width, fill: el.fill };
  if (el.shape === 'rect') return [{ t: 'rect', x: el.x, y: el.y, w: el.w, h: el.h, r: Math.min(8, el.w / 4, el.h / 4), ...paint }];
  if (el.shape === 'ellipse') {
    return [{ t: 'ellipse', cx: el.x + el.w / 2, cy: el.y + el.h / 2, rx: el.w / 2, ry: el.h / 2, ...paint }];
  }
  if (el.shape === 'line' || el.shape === 'arrow') {
    const [a, b] = linePoints(el);
    let d = `M${round1(a.x)} ${round1(a.y)}L${round1(b.x)} ${round1(b.y)}`;
    if (el.shape === 'arrow') {
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const size = Math.min(10 + el.width * 2.5, Math.hypot(b.x - a.x, b.y - a.y) * 0.6);
      const wing = (turn: number) => {
        const t = angle + Math.PI + turn;
        return `${round1(b.x + Math.cos(t) * size)} ${round1(b.y + Math.sin(t) * size)}`;
      };
      d += `M${wing(0.5)}L${round1(b.x)} ${round1(b.y)}L${wing(-0.5)}`;
    }
    return [{ t: 'path', d, stroke: el.color, sw: el.width }];
  }
  const d = `M${polygon(el)
    .map((p) => `${round1(p.x)} ${round1(p.y)}`)
    .join('L')}Z`;
  return [{ t: 'path', d, ...paint }];
}

/** Everything needed to draw one element, in page units. */
export function elementPrims(el: PageElement): Prim[] {
  let prims: Prim[];
  switch (el.type) {
    case 'stroke': {
      const highlighter = el.tool === 'highlighter';
      const d = el.pressure ? outlinePath(el.points, el.width) : linePath(el.points);
      prims = [
        {
          t: 'group',
          tx: el.x,
          ty: el.y,
          children: [
            el.pressure
              ? { t: 'path', d, fill: el.color, multiply: highlighter }
              : { t: 'path', d, stroke: el.color, sw: el.width, multiply: highlighter },
          ],
        },
      ];
      break;
    }
    case 'text': {
      const box = textLayout(el);
      const x = el.align === 'center' ? el.x + el.w / 2 : el.align === 'right' ? el.x + el.w : el.x;
      prims = box.lines.flatMap((line, i) =>
        linePrims(line, x, el.y + i * box.lineHeight + box.baseline, el.font, el.size, el.weight, el.color, el.align),
      );
      break;
    }
    case 'sticky': {
      const box = stickyLayout(el);
      prims = [
        { t: 'rect', x: el.x, y: el.y, w: el.w, h: el.h, r: 3, fill: el.color, shadow: true },
        ...box.lines.flatMap((line, i): Prim[] => {
          const y = el.y + STICKY_PAD - 4 + i * box.lineHeight + box.baseline;
          return y > el.y + el.h ? [] : linePrims(line, el.x + STICKY_PAD, y, 'hand', el.size, 400, colors.ink);
        }),
      ];
      break;
    }
    case 'shape':
      prims = shapePrims(el);
      break;
    case 'path': {
      const sx = el.w / el.vw || 1;
      const sy = el.h / el.vh || 1;
      prims = [
        {
          t: 'path',
          d: formatPath(transformPath(parsePath(el.d), sx, sy, el.x, el.y)),
          stroke: el.stroke,
          fill: el.fill,
          sw: el.width,
        },
      ];
      break;
    }
    case 'image':
      prims = [{ t: 'image', x: el.x, y: el.y, w: el.w, h: el.h, src: el.src }];
      break;
  }
  if (el.rot) prims = [{ t: 'group', rot: el.rot, cx: el.x + el.w / 2, cy: el.y + el.h / 2, children: prims }];
  return prims;
}

/** The box a person sees around the element, including stroke width and rotation. */
export function elementBounds(el: PageElement): Box {
  const pad = el.type === 'stroke' || el.type === 'shape' || el.type === 'path' ? el.width / 2 : 0;
  const box = rotatedBounds(el, el.rot);
  return { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 };
}

function strokePoint(el: { x: number; y: number; points: number[] }, i: number, stride: number): Point {
  return { x: el.x + el.points[i * stride]!, y: el.y + el.points[i * stride + 1]! };
}

function nearLines(lines: Point[][], p: Point, reach: number): boolean {
  return lines.some((line) => {
    for (let i = 1; i < line.length; i++) if (distanceToSegment(p, line[i - 1]!, line[i]!) <= reach) return true;
    return false;
  });
}

function insidePolygon(points: Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** True when a tap at `p` should pick this element. `slack` is extra reach in page units. */
export function hitElement(el: PageElement, p: Point, slack = 6): boolean {
  if (!contains(elementBounds(el), p, slack)) return false;
  const local = rotatePoint(p, { x: el.x + el.w / 2, y: el.y + el.h / 2 }, -(el.rot ?? 0));
  switch (el.type) {
    case 'stroke': {
      const stride = el.pressure ? 3 : 2;
      const n = el.points.length / stride;
      const reach = el.width / 2 + slack;
      if (n < 2) return Math.hypot(p.x - el.x, p.y - el.y) <= reach;
      for (let i = 1; i < n; i++) {
        if (distanceToSegment(p, strokePoint(el, i - 1, stride), strokePoint(el, i, stride)) <= reach) return true;
      }
      return false;
    }
    case 'shape': {
      const reach = el.width / 2 + slack;
      if (el.shape === 'line' || el.shape === 'arrow') return distanceToSegment(local, ...linePoints(el)) <= reach;
      if (el.shape === 'ellipse') {
        const rx = Math.max(1, el.w / 2);
        const ry = Math.max(1, el.h / 2);
        const r = Math.hypot((local.x - el.x - rx) / rx, (local.y - el.y - ry) / ry);
        return el.fill ? r <= 1 + reach / Math.min(rx, ry) : Math.abs(r - 1) * Math.min(rx, ry) <= reach;
      }
      const corners = polygon(el);
      if (el.fill && insidePolygon(corners, local)) return true;
      return nearLines([[...corners, corners[0]!]], local, reach);
    }
    case 'path': {
      const lines = flattenPath(transformPath(parsePath(el.d), el.w / el.vw || 1, el.h / el.vh || 1, el.x, el.y));
      if (el.fill && lines.some((l) => insidePolygon(l, local))) return true;
      return nearLines(lines, local, el.width / 2 + slack);
    }
    default:
      return contains(el, local, slack / 2);
  }
}

/** The topmost element under a tap. Marker ink is see-through, so what is under it comes first. */
export function pick(elements: PageElement[], p: Point, slack = 6): PageElement | null {
  const hits = elements.filter((el) => hitElement(el, p, slack)).sort(byPaintOrder);
  return hits.findLast((el) => el.type !== 'stroke' || el.tool !== 'highlighter') ?? hits.at(-1) ?? null;
}

/** True when an eraser dragged from `a` to `b` touches this stroke. */
export function eraserHits(el: PageElement, a: Point, b: Point, radius: number): boolean {
  if (el.type !== 'stroke') return false;
  const box = { x: Math.min(a.x, b.x) - radius, y: Math.min(a.y, b.y) - radius, w: Math.abs(a.x - b.x) + radius * 2, h: Math.abs(a.y - b.y) + radius * 2 };
  if (!intersects(elementBounds(el), box)) return false;
  const stride = el.pressure ? 3 : 2;
  const n = el.points.length / stride;
  const reach = radius + el.width / 2;
  if (n < 2) return distanceToSegment(el, a, b) <= reach;
  for (let i = 1; i < n; i++) {
    if (segmentDistance(a, b, strokePoint(el, i - 1, stride), strokePoint(el, i, stride)) <= reach) return true;
  }
  return false;
}

/**
 * What is left of a stroke after an eraser went from `a` to `b`: null when it was not touched,
 * otherwise the remaining pieces. The first piece keeps the id, `newId` names the others.
 */
export function cutStroke(el: StrokeElement, a: Point, b: Point, radius: number, newId: () => string): StrokeElement[] | null {
  if (!eraserHits(el, a, b, radius)) return null;
  const stride = el.pressure ? 3 : 2;
  const n = el.points.length / stride;
  const reach = radius + el.width / 2;
  const gone = (x: number, y: number) => distanceToSegment({ x: el.x + x, y: el.y + y }, a, b) <= reach;
  const runs: number[][] = [];
  let run: number[] | null = null;
  const add = (x: number, y: number, pressure: number) => {
    if (gone(x, y)) {
      run = null;
      return;
    }
    if (!run) runs.push((run = []));
    run.push(x, y);
    if (stride === 3) run.push(pressure);
  };
  for (let i = 0; i < n; i++) {
    const x = el.points[i * stride]!;
    const y = el.points[i * stride + 1]!;
    const p = stride === 3 ? el.points[i * 3 + 2]! : 0;
    if (i) {
      // Samples can be far apart, so the way between them is checked too.
      const px = el.points[(i - 1) * stride]!;
      const py = el.points[(i - 1) * stride + 1]!;
      const pp = stride === 3 ? el.points[(i - 1) * 3 + 2]! : 0;
      const steps = Math.min(400, Math.ceil(Math.hypot(x - px, y - py) / Math.max(1, reach / 3)));
      const near = steps > 1 && segmentDistance({ x: el.x + px, y: el.y + py }, { x: el.x + x, y: el.y + y }, a, b) <= reach;
      for (let k = 1; near && k < steps; k++) {
        const t = k / steps;
        const mx = px + (x - px) * t;
        const my = py + (y - py) * t;
        // Only the samples next to the gap are worth keeping.
        if (gone(mx, my)) run = null;
        else if (!run || gone(px + (x - px) * ((k + 1) / steps), py + (y - py) * ((k + 1) / steps))) add(mx, my, pp + (p - pp) * t);
      }
    }
    add(x, y, p);
  }
  return runs
    .filter((r) => r.length > stride)
    .map((r, i) => {
      const packed = packStroke(r, stride);
      return { ...el, ...packed, id: i ? newId() : el.id, x: round1(el.x + packed.x), y: round1(el.y + packed.y) };
    });
}

export function moveElement<T extends PageElement>(el: T, dx: number, dy: number): T {
  return { ...el, x: round1(el.x + dx), y: round1(el.y + dy) };
}

/** Fits an element that lived in box `from` into box `to`. */
export function scaleElement(el: PageElement, from: Box, to: Box): PageElement {
  const sx = from.w ? to.w / from.w : 1;
  const sy = from.h ? to.h / from.h : 1;
  const x = round1(to.x + (el.x - from.x) * sx);
  const y = round1(to.y + (el.y - from.y) * sy);
  const w = round1(el.w * sx);
  const h = round1(el.h * sy);
  const mean = Math.sqrt(Math.abs(sx * sy));
  switch (el.type) {
    case 'stroke': {
      const stride = el.pressure ? 3 : 2;
      const points = el.points.map((v, i) => (i % stride === 0 ? round1(v * sx) : i % stride === 1 ? round1(v * sy) : v));
      return { ...el, x, y, w, h, points, width: Math.max(0.5, round1(el.width * mean)) };
    }
    case 'text':
      return fitText({ ...el, x, y, size: Math.max(6, round1(el.size * mean)), w: Math.max(12, w), auto: false });
    case 'sticky':
      return { ...el, x, y, w: Math.max(60, w), h: Math.max(48, h) };
    default:
      return { ...el, x, y, w: Math.max(1, w), h: Math.max(1, h) };
  }
}

export function selectionBounds(elements: PageElement[]): Box | null {
  return union(elements.map((el) => rotatedBounds(el, el.rot)));
}

/** All words on a page, top to bottom, for search and for Pip. */
export function pageText(elements: PageElement[]): string {
  return elements
    .filter((el): el is TextElement | StickyElement => el.type === 'text' || el.type === 'sticky')
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((el) => (el.type === 'sticky' ? `[Sticky note] ${el.text}` : el.text) + (el.type === 'text' && el.link ? ` (${el.link})` : ''))
    .filter((t) => t.trim())
    .join('\n');
}
