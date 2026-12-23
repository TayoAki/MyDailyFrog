import fs from 'node:fs/promises';
import { PAGE_H, PAGE_W, svgDocument, type Prim } from '@frog/core';
import { renderAsync } from '@resvg/resvg-js';
import { asShape, piecesOf } from './words';

export interface Picture {
  mime: string;
  data: Uint8Array;
}
export type LoadPicture = (id: string) => Promise<Picture | null>;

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

/** The picture renderer sees no words. It would mix fonts, and it puts the vowel signs of many scripts in the wrong place. */
async function withoutWords(prims: Prim[]): Promise<Prim[]> {
  const out: Prim[] = [];
  for (const p of prims) {
    if (p.t === 'group') out.push({ ...p, children: await withoutWords(p.children) });
    else if (p.t === 'text') out.push(...(await Promise.all((await piecesOf(p)).map(asShape))));
    else out.push(p);
  }
  return out;
}

export async function toPng(
  prims: Prim[],
  size: { width: number; height: number; scale: number },
  options: { load?: LoadPicture } = {},
): Promise<Buffer> {
  const pictures = options.load ? await loadPictures(prims, options.load) : new Map<string, Picture>();
  const svg = svgDocument(await withoutWords(prims), size.width, size.height, {
    scale: size.scale,
    image: (id) => {
      if (id.startsWith('data:')) return id;
      const p = pictures.get(id);
      return p ? `data:${p.mime};base64,${Buffer.from(p.data).toString('base64')}` : null;
    },
  });
  const image = await renderAsync(svg, { font: { loadSystemFonts: false }, logLevel: 'off' });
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
