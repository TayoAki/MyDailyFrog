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
