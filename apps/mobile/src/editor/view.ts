import { clamp, contentColumn, elementBounds, PAGE_H, PAGE_W, union, type Box, type PageElement } from '@frog/core';

/** Where the paper is: its top left corner on the stage, in screen units, and how large it is drawn. */
export interface View {
  tx: number;
  ty: number;
  scale: number;
}

/** The area the paper moves in, and how much of it the toolbar covers. */
export interface Stage {
  w: number;
  h: number;
  top: number;
  bottom: number;
}

export const MAX_SCALE = 6;
const EDGE = 16;

/** Keeps the paper from being lost off screen. */
export function clampView(v: View, stage: Stage): View {
  'worklet';
  const w = PAGE_W * v.scale;
  const h = PAGE_H * v.scale;
  const tx = w + EDGE * 2 <= stage.w ? (stage.w - w) / 2 : clamp(v.tx, stage.w - w - EDGE, EDGE);
  const ty = h + stage.top + stage.bottom <= stage.h ? stage.top : clamp(v.ty, stage.h - stage.bottom - h, stage.top);
  return { tx, ty, scale: v.scale };
}

/** Changes the zoom while the point under (x, y) stays where it is. */
export function zoomView(v: View, scale: number, x: number, y: number, stage: Stage, least: number): View {
  'worklet';
  const next = clamp(scale, least, MAX_SCALE);
  const k = next / v.scale;
  return clampView({ tx: x - (x - v.tx) * k, ty: y - (y - v.ty) * k, scale: next }, stage);
}

/** Papers on which people write in a column, so the margins may fall off a small screen. */
const COLUMN = new Set(['blank', 'ruled', 'dots', 'square', 'margin', 'narrow', 'wide', 'fine-dots', 'graph']);

/** The part of the page that has to fit. */
export function readingSpan(template: string, elements: PageElement[]): { x: number; w: number } {
  if (!COLUMN.has(template)) return { x: 0, w: PAGE_W };
  const column = contentColumn(template);
  const box = union([{ x: column.x - 28, y: 0, w: column.w + 56, h: 1 }, ...elements.map(elementBounds)])!;
  const x = Math.max(0, box.x);
  return { x, w: Math.min(PAGE_W, box.x + box.w) - x };
}

/** How a page is first shown: at full size when there is room, otherwise as large as its notes allow. */
export function homeView(stage: Stage, template: string, elements: PageElement[]): View {
  const span = readingSpan(template, elements);
  const margin = stage.w < 600 ? 8 : 32;
  const scale = Math.min(1, Math.max(0.1, (stage.w - margin * 2) / span.w));
  return clampView({ tx: stage.w / 2 - (span.x + span.w / 2) * scale, ty: stage.top, scale }, stage);
}

const PAD = 40;

/** Zooms out when a box does not fit as a whole, but never further than the page is usually shown. */
export function fitView(v: View, box: Box, stage: Stage, least: number): View {
  const room = { w: stage.w - PAD * 2, h: stage.h - stage.top - stage.bottom - PAD * 2 };
  const scale = Math.max(Math.min(v.scale, room.w / box.w, room.h / box.h), Math.min(v.scale, least));
  if (scale > v.scale * 0.99) return v;
  return zoomView(v, scale, stage.w / 2, stage.top + (stage.h - stage.top - stage.bottom) / 2, stage, scale);
}

/** Moves the view as little as needed to bring a box into sight. */
export function revealView(v: View, box: Box, stage: Stage): View {
  const pad = PAD;
  const top = v.ty + box.y * v.scale - pad;
  const bottom = v.ty + (box.y + box.h) * v.scale + pad;
  let ty = v.ty;
  if (top < stage.top || bottom - top > stage.h - stage.top - stage.bottom) ty += stage.top - top;
  else if (bottom > stage.h - stage.bottom) ty -= bottom - (stage.h - stage.bottom);
  const left = v.tx + box.x * v.scale - pad;
  const right = v.tx + (box.x + box.w) * v.scale + pad;
  let tx = v.tx;
  if (left < 0 || right - left > stage.w) tx -= left;
  else if (right > stage.w) tx -= right - stage.w;
  return clampView({ tx, ty, scale: v.scale }, stage);
}
