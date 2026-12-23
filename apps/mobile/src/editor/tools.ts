import { HIGHLIGHT_COLORS, PEN_COLORS, STICKY_COLORS, type FontName, type ShapeKind } from '@frog/core';
import { create } from 'zustand';
import { load, save } from '@/lib/kv';

export type Tool = 'select' | 'pen' | 'highlighter' | 'eraser' | 'text' | 'sticky' | 'shape';

/** Three colours within reach. Each can be swapped for any other. */
export interface Palette {
  colors: string[];
  at: number;
}

export interface Tools {
  pen: Palette & { width: number };
  highlighter: Palette & { width: number };
  sticky: Palette;
  text: { font: FontName; size: number; bold: boolean };
  shape: ShapeKind;
  /** Removes whole strokes, or only what it touches. */
  eraser: 'stroke' | 'part';
  /** A finger draws. Turned off once a stylus is used, so a resting hand leaves no marks. */
  finger: boolean;
}

export type PaletteName = 'pen' | 'highlighter' | 'sticky';

const DEFAULTS: Tools = {
  pen: { colors: [...PEN_COLORS], at: 0, width: 3 },
  highlighter: { colors: HIGHLIGHT_COLORS.slice(0, 3), at: 0, width: 18 },
  sticky: { colors: STICKY_COLORS.slice(0, 3), at: 0 },
  text: { font: 'hand', size: 29, bold: false },
  shape: 'rect',
  eraser: 'stroke',
  finger: true,
};

const KEY = 'editor/tools';

/** How the tools are set up. The same for every notebook on this device. */
export const useTools = create<Tools>(() => DEFAULTS);

let loaded = false;
export function loadTools(): void {
  if (loaded) return;
  loaded = true;
  void load<Partial<Tools>>(KEY).then((kept) => kept && useTools.setState(kept));
}

export function setTools(change: Partial<Tools>): void {
  useTools.setState(change);
  void save({ [KEY]: useTools.getState() });
}

/** Which colours belong to a tool. Text and shapes use the pen's. */
export const paletteOf = (tool: Tool): PaletteName => (tool === 'highlighter' || tool === 'sticky' ? tool : 'pen');

export function currentColor(name: PaletteName): string {
  const palette = useTools.getState()[name];
  return palette.colors[palette.at] ?? palette.colors[0]!;
}

export function pickColor(name: PaletteName, at: number): void {
  const tools = useTools.getState();
  setTools({ [name]: { ...tools[name], at } });
}

/** Puts a colour in the slot that is in use, unless it already has one of its own. */
export function swapColor(name: PaletteName, color: string): void {
  const palette = useTools.getState()[name];
  const known = palette.colors.indexOf(color);
  const colors = known >= 0 ? palette.colors : palette.colors.map((c, i) => (i === palette.at ? color : c));
  setTools({ [name]: { ...palette, colors, at: known >= 0 ? known : palette.at } });
}
