import fs from 'node:fs/promises';
import type { Blob, Font } from 'harfbuzzjs';
import { fontFiles, type FontFile } from './fonts';
import type { FontAt } from './installed';

type Outline = ReturnType<Font['glyphToJson']>;

/** Comes with the first export, so a server where nobody exports does without it. */
let library: Promise<typeof import('harfbuzzjs')> | undefined;
const harfbuzz = () => (library ??= import('harfbuzzjs'));

interface Opened {
  font: Font;
  /** Outlines by glyph, because most letters come back many times. */
  known: Map<number, Outline>;
}

const files = new Map<string, Blob>();
const opened = new Map<string, Opened>();

async function open(at: FontFile | FontAt): Promise<Opened> {
  const { file, index } = typeof at === 'string' ? { file: fontFiles[at], index: 0 } : at;
  const key = `${file}#${index}`;
  let o = opened.get(key);
  if (!o) {
    const { Blob, Face, Font } = await harfbuzz();
    const data = files.get(file) ?? new Blob(await fs.readFile(file));
    files.set(file, data);
    o = { font: new Font(new Face(data, index)), known: new Map() };
    o.font.setScale(1000, 1000);
    opened.set(key, o);
  }
  return o;
}

/**
 * Words of one direction as an SVG path, in thousandths of the font size from the start of the baseline, and how long they
 * are. HarfBuzz, which browsers use too, joins, stacks and moves the letters the way their script wants it.
 */
export async function outline(text: string, at: FontFile | FontAt, back: boolean, spacing = 0): Promise<{ d: string; width: number }> {
  const { Buffer, Direction, shape } = await harfbuzz();
  const { font, known } = await open(at);
  const run = new Buffer();
  run.addText(text);
  run.guessSegmentProperties();
  run.setDirection(back ? Direction.RTL : Direction.LTR);
  shape(font, run);
  const d: string[] = [];
  let x = 0;
  for (const { codepoint: glyph, xAdvance = 0, xOffset = 0, yOffset = 0 } of run.getGlyphInfosAndPositions()) {
    let letter = known.get(glyph);
    if (!letter) known.set(glyph, (letter = font.glyphToJson(glyph)));
    for (const { type, values } of letter) {
      d.push(type, values.map((v, i) => (i % 2 ? -(v + yOffset) : v + x + xOffset).toFixed(0)).join(' '));
    }
    x += xAdvance && xAdvance + spacing;
  }
  return { d: d.join(''), width: x };
}
