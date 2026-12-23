import { backwardWords, measure, type Prim } from '@frog/core';
import { emojiSvg, fontFor, hasGlyphs, type FontFile } from './fonts';
import { installedFont, type FontAt } from './installed';
import { outline } from './shape';

export type Words = Extract<Prim, { t: 'text' }>;

/** Part of a line: words that one font can write, or an emoji. `back` is set for words that are read from right to left. */
type Part = { text: string; back?: boolean } & ({ font: FontFile | FontAt; emoji?: undefined } | { font?: undefined; emoji: Buffer });
/** The same, placed where it belongs. */
export type Piece = Part & { words: Words };

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const EMOJI = /^(?:\p{Emoji_Presentation}|\p{Regional_Indicator}|\p{Emoji}\ufe0f|\p{Extended_Pictographic}\u200d)/u;

const NUMBER = /(\p{Nd}+(?:[.,:/]\p{Nd}+)*)/u;

/** Splits a line where the reading direction changes, in the order it is seen from left to right. */
function directions(line: string): { text: string; back: boolean }[] {
  const out: { text: string; back: boolean }[] = [];
  let at = 0;
  for (const { index, text: words } of backwardWords(line)) {
    out.push({ text: line.slice(at, index), back: false });
    // Numbers are read from the left everywhere.
    out.push(...words.split(NUMBER).map((text, i) => ({ text, back: i % 2 === 0 })).reverse());
    at = index + words.length;
  }
  out.push({ text: line.slice(at), back: false });
  return out.filter((part) => part.text);
}

/** The first font that has all of these letters: the one it should be, two more of ours, or one that is installed. */
async function fontOf(text: string, p: Words): Promise<FontFile | FontAt | null> {
  const ours: FontFile[] = [fontFor(p.font, p.weight), fontFor('sans', p.weight), p.weight === 700 ? 'fallback700' : 'fallback400'];
  return ours.find((f) => hasGlyphs(f, text)) ?? installedFont(text, p.weight);
}

/** Letters of one word that come from several fonts tear scripts such as Hindi apart, so every word gets a font that has all of it. */
async function split(text: string, p: Words): Promise<Part[]> {
  const out: Part[] = [];
  const add = (more: string, font: FontFile | FontAt) => {
    const last = out.at(-1);
    if (last?.font === font) last.text += more;
    else out.push({ text: more, font });
  };
  const addWord = async (word: string) => {
    if (!word) return;
    const font = await fontOf(word, p);
    if (font) return add(word, font);
    // No font has the whole word, so several have to do. What none of them has becomes an empty box.
    for (const { segment } of graphemes.segment(word)) add(segment, (await fontOf(segment, p)) ?? 'fallback400');
  };
  let word = '';
  for (const { segment } of graphemes.segment(text)) {
    const emoji = EMOJI.test(segment) ? emojiSvg(segment) : null;
    if (!emoji) word += segment;
    if (emoji || segment === ' ') {
      await addWord(word);
      word = '';
    }
    if (emoji) out.push({ text: segment, emoji });
  }
  await addWord(word);
  return out;
}

export async function piecesOf(line: Words): Promise<Piece[]> {
  const p = { ...line, text: line.text.normalize('NFC').replace(/\p{Cc}/gu, '') };
  const own = fontFor(p.font, p.weight);
  if (hasGlyphs(own, p.text)) return [{ text: p.text, font: own, words: p }];
  const parts: Part[] = [];
  for (const { text, back } of directions(p.text)) {
    const some = (await split(text, p)).map((part) => ({ ...part, back }));
    parts.push(...(back ? some.reverse() : some));
  }
  const room = (text: string) => measure(text, p.font, p.size, p.weight);
  const natural = room(p.text);
  const total = p.w ?? natural;
  let x = p.anchor === 'middle' ? p.x - total / 2 : p.anchor === 'end' ? p.x - total : p.x;
  return parts.map((part) => {
    const w = natural ? (room(part.text) * total) / natural : 0;
    x += w;
    return { ...part, words: { ...p, text: part.text, x: x - w, w, anchor: undefined } };
  });
}

/** Whether the letters are simply set one after the other. Others join, stack or change places. */
export const isPlain = ({ text, back }: Piece): boolean => !back && !/\p{M}/u.test(text);

/** An emoji as a square picture. Fonts with colored emoji are different everywhere, and our renderer cannot draw them. */
export function emojiPicture({ x, y, w = 0, size }: Words, emoji: Buffer): Extract<Prim, { t: 'image' }> {
  return { t: 'image', x, y: y - size * 0.85, w, h: size, src: `data:image/svg+xml;base64,${emoji.toString('base64')}` };
}

/** Words as a shape, which looks the same wherever it is drawn. */
export async function asShape(piece: Piece): Promise<Prim> {
  const { words: p, font, emoji, back = false } = piece;
  if (emoji) return emojiPicture(p, emoji);
  const k = p.size / 1000;
  const { d, width } = await outline(p.text, font, back, (p.spacing ?? 0) / k);
  const w = p.w ?? width * k;
  const x = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x;
  return { t: 'group', tx: x, ty: p.y, sx: width ? w / width : k, sy: k, children: [{ t: 'path', d, fill: p.fill }] };
}
