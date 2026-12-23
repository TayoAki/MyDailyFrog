import { METRICS } from './metrics';
import { HAND_LINE, SANS_LINE, SERIF_LINE } from './theme';
import type { FontName, Weight } from './types';

export type FontKey = 'hand400' | 'hand700' | 'sans400' | 'sans700' | 'serif700';

export function fontKey(font: FontName, weight: Weight): FontKey {
  if (font === 'serif') return 'serif700';
  return `${font}${weight}` as FontKey;
}

export function lineHeight(font: FontName, size: number): number {
  return size * (font === 'hand' ? HAND_LINE : font === 'serif' ? SERIF_LINE : SANS_LINE);
}

const tables = new Map<string, Map<number, number>>();

function table(key: FontKey): Map<number, number> {
  let map = tables.get(key);
  if (!map) {
    map = new Map();
    for (const [start, widths] of METRICS[key]!.runs) widths.forEach((w, i) => map!.set(start + i, w));
    tables.set(key, map);
  }
  return map;
}

/** True when the font can draw this character itself. */
export function covers(key: FontKey, codePoint: number): boolean {
  return table(key).has(codePoint);
}

function isWide(c: number): boolean {
  return (
    (c >= 0x1100 && c <= 0x115f) ||
    (c >= 0x2e80 && c <= 0xa4cf) ||
    (c >= 0xac00 && c <= 0xd7a3) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe6f) ||
    (c >= 0xff00 && c <= 0xff60) ||
    (c >= 0x1f300 && c <= 0x1faff) ||
    (c >= 0x20000 && c <= 0x3fffd)
  );
}

const JOINER = 0x200d;

/** Width in thousandths of the font size. `before` matters because joined emoji are drawn as one. */
function charWidth(key: FontKey, c: number, before: number): number {
  const own = table(key).get(c);
  if (own !== undefined) return own;
  const mark = c < 32 || c === JOINER || (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0x300 && c <= 0x36f) || (c >= 0x20d0 && c <= 0x20f0);
  if (mark || before === JOINER || (c >= 0x1f3fb && c <= 0x1f3ff) || (c >= 0xe0020 && c <= 0xe007f)) return 0;
  // Two of these letters make one flag.
  if (c >= 0x1f1e6 && c <= 0x1f1ff) return 500;
  if (isWide(c)) return 1000;
  if (c >= 0x2600 && c <= 0x27bf) return 840;
  return table('sans400').get(c) ?? 620;
}

export function measure(text: string, font: FontName, size: number, weight: Weight = 400): number {
  const key = fontKey(font, weight);
  let total = 0;
  let before = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    total += charWidth(key, c, before);
    before = c;
  }
  return (total * size) / 1000;
}

/** Distance from the top of a line to its baseline. */
export function baseline(font: FontName, size: number, weight: Weight = 400): number {
  const m = METRICS[fontKey(font, weight)]!;
  const content = (m.ascent + m.descent) / 1000;
  return (lineHeight(font, size) - content * size) / 2 + (m.ascent / 1000) * size;
}

function breakable(ch: string): boolean {
  return isWide(ch.codePointAt(0)!);
}

/** Splits text into pieces that must stay together: words, spaces and single wide characters. */
function pieces(line: string): string[] {
  const out: string[] = [];
  let word = '';
  let space = '';
  for (const ch of line) {
    if (ch === ' ' || ch === '\t') {
      if (word) out.push(word);
      word = '';
      space += ch === '\t' ? '    ' : ch;
      continue;
    }
    if (space) out.push(space);
    space = '';
    if (breakable(ch)) {
      if (word) out.push(word);
      word = '';
      out.push(ch);
    } else {
      word += ch;
    }
  }
  if (word) out.push(word);
  if (space) out.push(space);
  return out;
}

/** Greedy line breaking, the same rule every platform text view uses. */
export function wrap(text: string, width: number, font: FontName, size: number, weight: Weight = 400): string[] {
  const out: string[] = [];
  const limit = width + 0.5;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    let line = '';
    let used = 0;
    for (const piece of pieces(raw)) {
      const w = measure(piece, font, size, weight);
      if (piece.trim() === '') {
        line += piece;
        used += w;
        continue;
      }
      if (used + w <= limit) {
        line += piece;
        used += w;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = '';
      used = 0;
      if (w <= limit) {
        line = piece;
        used = w;
        continue;
      }
      // A single word longer than the line is split between characters.
      for (const ch of piece) {
        const cw = measure(ch, font, size, weight);
        if (line && used + cw > limit) {
          out.push(line);
          line = '';
          used = 0;
        }
        line += ch;
        used += cw;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

export interface TextLayout {
  lines: string[];
  /** Width of the longest line. */
  width: number;
  height: number;
  lineHeight: number;
  baseline: number;
}

export function layoutText(text: string, width: number, font: FontName, size: number, weight: Weight = 400): TextLayout {
  const lines = wrap(text, width, font, size, weight);
  const lh = lineHeight(font, size);
  let widest = 0;
  for (const l of lines) widest = Math.max(widest, measure(l, font, size, weight));
  return { lines, width: widest, height: lines.length * lh, lineHeight: lh, baseline: baseline(font, size, weight) };
}

export interface TextRun {
  text: string;
  font: FontName;
  /** Offset from the start of the line. */
  x: number;
  /** Set when none of our fonts has these characters. Whatever font the system uses is squeezed to this width. */
  w?: number;
}

/**
 * Splits a line wherever its font has no glyph, such as an arrow in handwriting.
 * Renderers disagree about font fallback, so the choice is made here once.
 */
export function textRuns(line: string, font: FontName, size: number, weight: Weight = 400): TextRun[] {
  const own = fontKey(font, weight);
  const sans = fontKey('sans', weight);
  const out: { text: string; x: number; w: number; kind: number }[] = [];
  let x = 0;
  let before = 0;
  for (const ch of line) {
    const c = ch.codePointAt(0)!;
    const last = out.at(-1);
    const width = charWidth(own, c, before);
    const joins = c === 32 || width === 0;
    const kind = joins && last ? last.kind : covers(own, c) || joins ? 0 : covers(sans, c) ? 1 : 2;
    const w = (width * size) / 1000;
    before = c;
    if (last && last.kind === kind) {
      last.text += ch;
      last.w += w;
    } else {
      out.push({ text: ch, x, w, kind });
    }
    x += w;
  }
  return out.map((r) => ({ text: r.text, font: r.kind ? 'sans' : font, x: r.x, w: r.kind === 2 ? r.w : undefined }));
}
