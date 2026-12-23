import fs from 'node:fs/promises';
import { measure, PAGE_H, PAGE_W, svgDocument, type Prim } from '@frog/core';
import { renderAsync, type ResvgRenderOptions } from '@resvg/resvg-js';
import { emojiSvg, fontFiles, hasGlyphs } from './fonts';

export interface Picture {
  mime: string;
  data: Uint8Array;
}
export type LoadPicture = (id: string) => Promise<Picture | null>;

const ownFonts = Object.values(fontFiles);

export function allText(prims: Prim[]): string {
  return prims.map((p) => (p.t === 'text' ? p.text : p.t === 'group' ? allText(p.children) : '')).join('');
}

function pictureIds(prims: Prim[]): string[] {
  return prims.flatMap((p) => (p.t === 'image' ? [p.src] : p.t === 'group' ? pictureIds(p.children) : []));
}

export async function loadPictures(prims: Prim[], load: LoadPicture): Promise<Map<string, Picture>> {
  const out = new Map<string, Picture>();
  await Promise.all(
    [...new Set(pictureIds(prims))].map(async (id) => {
      const picture = await load(id);
      if (picture) out.set(id, picture);
    }),
  );
  return out;
}

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const EMOJI = /^(?:\p{Emoji_Presentation}|\p{Regional_Indicator}|\p{Emoji}\ufe0f|\p{Extended_Pictographic}\u200d)/u;

export const hasEmoji = (text: string): boolean => [...graphemes.segment(text)].some((g) => EMOJI.test(g.segment));

/** The picture renderer has no colour glyphs, so each emoji is drawn as a small picture instead. */
export function emojiAsPictures(prims: Prim[]): Prim[] {
  return prims.flatMap((p): Prim[] => {
    if (p.t === 'group') return [{ ...p, children: emojiAsPictures(p.children) }];
    if (p.t !== 'text' || !/[\u00a9-\u{1ffff}]/u.test(p.text)) return [p];
    const parts = [...graphemes.segment(p.text)].map((g) => ({ text: g.segment, svg: EMOJI.test(g.segment) ? emojiSvg(g.segment) : null }));
    if (!parts.some((g) => g.svg)) return [p];
    const total = measure(p.text, p.font, p.size, p.weight);
    let x = p.anchor === 'middle' ? p.x - total / 2 : p.anchor === 'end' ? p.x - total : p.x;
    const out: Prim[] = [];
    let words: Extract<Prim, { t: 'text' }> | null = null;
    for (const { text, svg } of parts) {
      const w = measure(text, p.font, p.size, p.weight);
      if (svg) {
        out.push({ t: 'image', x, y: p.y - p.size * 0.85, w, h: p.size, src: `data:image/svg+xml;base64,${svg.toString('base64')}` });
        words = null;
      } else if (words) {
        words.text += text;
        words.w! += w;
      } else {
        words = { ...p, x, text, anchor: undefined, w };
        out.push(words);
      }
      x += w;
    }
    return out.filter((o) => o.t !== 'text' || o.text.trim());
  });
}

/** System fonts are slow to load, so they are only used for text our own fonts cannot show, such as Chinese or emoji. */
function fontOptions(text: string, extraDir?: string): NonNullable<ResvgRenderOptions['font']> {
  const covered = [...new Set(text)].every((ch) => hasGlyphs('hand400', ch) || hasGlyphs('sans400', ch) || hasGlyphs('fallback400', ch));
  return {
    fontFiles: ownFonts,
    fontDirs: !covered && extraDir ? [extraDir] : [],
    loadSystemFonts: !covered,
    defaultFontFamily: 'DM Sans',
    sansSerifFamily: 'DM Sans',
  };
}

export async function toPng(
  prims: Prim[],
  size: { width: number; height: number; scale: number },
  options: { load?: LoadPicture; fontsDir?: string } = {},
): Promise<Buffer> {
  const pictures = options.load ? await loadPictures(prims, options.load) : new Map<string, Picture>();
  const drawn = emojiAsPictures(prims);
  const svg = svgDocument(drawn, size.width, size.height, {
    scale: size.scale,
    image: (id) => {
      if (id.startsWith('data:')) return id;
      const p = pictures.get(id);
      return p ? `data:${p.mime};base64,${Buffer.from(p.data).toString('base64')}` : null;
    },
  });
  const image = await renderAsync(svg, { font: fontOptions(allText(drawn), options.fontsDir), logLevel: 'off' });
  return image.asPng();
}

export const pageSize = (scale: number) => ({ width: PAGE_W, height: PAGE_H, scale });

export async function readPicture(file: string, mime: string): Promise<Picture | null> {
  try {
    return { mime, data: await fs.readFile(file) };
  } catch {
    return null;
  }
}
