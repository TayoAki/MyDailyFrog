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
/** Accents and vowel signs that sit on the letter before them, and characters nobody sees. */
const NO_WIDTH = /[\p{Mn}\p{Me}\p{Cf}\p{Cc}]/u;
/** Vowel signs that stand next to their letter, as in Hindi. */
const SPACING_MARK = /\p{Mc}/u;

/**
 * How wide the letters of other scripts are on average, by block of 128 characters. Our fonts lack them, so the system
 * picks the font and the painters fit the words into this width. A good guess keeps the letters in shape.
 */
const OTHER_SCRIPTS: Record<number, number> = {
  0x0b: 520, // Hebrew
  0x0c: 470, // Arabic, up to 0x11
  0x0d: 470,
  0x0e: 470,
  0x0f: 470,
  0x10: 470,
  0x11: 470,
  0x12: 600, // Devanagari
  0x13: 650, // Bengali
  0x14: 590, // Gurmukhi
  0x15: 580, // Gujarati
  0x17: 970, // Tamil
  0x18: 815, // Telugu
  0x19: 775, // Kannada
  0x1a: 980, // Malayalam
  0x1b: 900, // Sinhala
  0x1c: 520, // Thai
  0x1d: 530, // Lao
  0x20: 815, // Burmese
  0x2f: 580, // Khmer
};

/** Width in thousandths of the font size. `before` matters because joined emoji are drawn as one. */
function charWidth(key: FontKey, c: number, before: number): number {
  const own = table(key).get(c);
  if (own !== undefined) return own;
  const ch = String.fromCodePoint(c);
  if (NO_WIDTH.test(ch) || (before === JOINER && c > 0x2000) || (c >= 0x1f3fb && c <= 0x1f3ff)) return 0;
  // Two of these letters make one flag.
  if (c >= 0x1f1e6 && c <= 0x1f1ff) return 500;
  if (isWide(c)) return 1000;
  if (c >= 0x2600 && c <= 0x27bf) return 840;
  if (SPACING_MARK.test(ch)) return 300;
  return table('sans400').get(c) ?? OTHER_SCRIPTS[c >> 7] ?? 620;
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
        if (line && used + cw > limit && !SPACING_MARK.test(ch)) {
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

/** Hebrew, Arabic and their neighbors. */
const RTL = '[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc\\u{10800}-\\u{10fff}\\u{1e800}-\\u{1efff}]';
/** From the first letter that is read from the right to the last one, or to a number after it. */
const BACKWARD = new RegExp(`${RTL}(?:(?:${RTL}|\\P{L})*(?:${RTL}|\\p{Nd}))?`, 'gu');
const OPENS: Record<string, string> = { ')': '(', ']': '[' };

/** The words of a line that are read from right to left, with everything that goes with them. */
export function backwardWords(line: string): { index: number; text: string }[] {
  return [...line.matchAll(BACKWARD)].map(({ 0: text, index }) => {
    // A bracket that was opened among these words is closed among them, too.
    const next = line[index + text.length] ?? '';
    const opens = OPENS[next];
    return { index, text: opens && text.split(opens).length > text.split(next).length ? text + next : text };
  });
}

/** Both scripts our fonts can write. Other letters they have, such as μ and π, are only there as symbols. */
const OUR_SCRIPTS = /[\p{Script=Latin}\p{Script=Cyrillic}]/u;
const GREEK = /\p{Script=Greek}/u;
const LETTER = /[\p{L}\p{M}]/u;

/**
 * Splits a line wherever its font has no glyph, such as an arrow in handwriting.
 * Renderers disagree about font fallback, so the choice is made here once.
 */
export function textRuns(line: string, font: FontName, size: number, weight: Weight = 400): TextRun[] {
  const own = fontKey(font, weight);
  const sans = fontKey('sans', weight);
  const chars = [...line];
  const codes = chars.map((ch) => ch.codePointAt(0)!);
  if (codes.every((c) => covers(own, c))) return [{ text: line, font, x: 0 }];
  const widths = codes.map((c, i) => charWidth(own, c, codes[i - 1] ?? 0));
  const greek = (i: number) => GREEK.test(chars[i] ?? '');
  /** 0 for the font itself, 1 for DM Sans, 2 for a font of the system. */
  const kinds: number[] = [];
  /** The last letter of another script. */
  let foreign = -1;
  codes.forEach((c, i) => {
    if ((c === 32 || widths[i] === 0) && i) kinds.push(kinds[i - 1]!);
    else if (greek(i) && (greek(i - 1) || greek(i + 1))) kinds.push(2);
    else kinds.push(covers(own, c) || c === 32 || widths[i] === 0 ? 0 : covers(sans, c) ? 1 : 2);
    if (OUR_SCRIPTS.test(chars[i]!)) foreign = -1;
    else if (kinds[i] === 2 && LETTER.test(chars[i]!)) {
      // What stands between two foreign words looks like them.
      if (foreign >= 0) kinds.fill(2, foreign, i);
      foreign = i;
    }
  });
  // Words that are read from the right have to stay in one run, or they end up in the wrong order.
  for (const { index, text } of backwardWords(line)) {
    const from = [...line.slice(0, index)].length;
    kinds.fill(2, from, from + [...text].length);
  }
  const out: { text: string; x: number; w: number; kind: number }[] = [];
  let x = 0;
  chars.forEach((ch, i) => {
    const w = (widths[i]! * size) / 1000;
    const last = out.at(-1);
    if (last && last.kind === kinds[i]) {
      last.text += ch;
      last.w += w;
    } else {
      out.push({ text: ch, x, w, kind: kinds[i]! });
    }
    x += w;
  });
  return out.map((r) => ({ text: r.text, font: r.kind ? 'sans' : font, x: r.x, w: r.kind === 2 ? r.w : undefined }));
}
