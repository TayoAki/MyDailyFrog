import { byPaintOrder, elementPrims, PAGE_H, PAGE_W, templatePrims, type PageElement } from '@frog/core';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';
import type { Skia as SkiaApi } from '@shopify/react-native-skia';
import { pagePicture, paperPicture, type Supplies } from '@/draw/skia';
import { toPng } from '../../server/src/render';
import { startSkia } from './fakes/skia';

// Phones paint pages with Skia, exports are made by the server. Both have to give the same picture.

const FILES = {
  Caveat_400Regular: 'caveat/400Regular',
  Caveat_700Bold: 'caveat/700Bold',
  DMSans_400Regular: 'dm-sans/400Regular',
  DMSans_700Bold: 'dm-sans/700Bold',
  Fraunces_700Bold: 'fraunces/700Bold',
};
const root = new URL('../../../node_modules/@expo-google-fonts/', import.meta.url);
const photo = readFileSync(new URL('../assets/icon.png', import.meta.url));

const wave = (stride: 2 | 3) => Array.from({ length: 60 }, (_, i) => [i * 9, 60 + Math.sin(i / 3) * 50, ...(stride === 3 ? [0.2 + 0.8 * Math.abs(Math.sin(i / 7))] : [])]).flat();
const base = { pageId: 'page01', updatedAt: 0, w: 540, h: 120 };
const PAGE: PageElement[] = [
  { ...base, id: 'text01', z: 1, x: 100, y: 80, w: 700, h: 90, type: 'text', text: 'Hand written, Größe & café → done', font: 'hand', size: 64, weight: 400, color: '#174e39' },
  { ...base, id: 'text02', z: 2, x: 100, y: 190, w: 500, h: 90, type: 'text', text: 'Clean and centred\nsecond line', font: 'sans', size: 29, weight: 400, color: '#193a30', align: 'center' },
  { ...base, id: 'text03', z: 3, x: 620, y: 190, w: 420, h: 90, type: 'text', text: 'Classic, right', font: 'serif', size: 40, weight: 700, color: '#9d84d5', align: 'right' },
  { ...base, id: 'text04', z: 4, x: 100, y: 300, w: 600, h: 60, type: 'text', text: 'Turned bold note', font: 'hand', size: 44, weight: 700, color: '#ec9465', rot: -6 },
  { ...base, id: 'note01', z: 5, x: 780, y: 300, w: 260, h: 180, type: 'sticky', text: 'Buy seeds and a small pot for the window', color: '#ffefa3', size: 26, rot: 3 },
  { ...base, id: 'ink001', z: 6, x: 100, y: 420, type: 'stroke', tool: 'pen', color: '#174e39', width: 5, points: wave(2) },
  { ...base, id: 'ink002', z: 7, x: 100, y: 540, type: 'stroke', tool: 'pen', color: '#174e39', width: 8, points: wave(3), pressure: true },
  { ...base, id: 'ink003', z: 8, x: 100, y: 100, type: 'stroke', tool: 'highlighter', color: '#ffe98f', width: 36, points: wave(2) },
  { ...base, id: 'ink004', z: 9, x: 760, y: 560, w: 0, h: 0, type: 'stroke', tool: 'pen', color: '#174e39', width: 12, points: [0, 0] },
  ...(['rect', 'ellipse', 'triangle', 'diamond', 'star', 'line', 'arrow'] as const).map(
    (shape, i): PageElement => ({ ...base, id: `shape${i}`, z: 10 + i, x: 100 + (i % 4) * 230, y: 700 + Math.floor(i / 4) * 200, w: 180, h: 150, type: 'shape', shape, color: '#193a30', width: 3, fill: i % 2 ? '#e0f2d3' : undefined, flipY: shape === 'arrow' }),
  ),
  { ...base, id: 'path01', z: 20, x: 800, y: 900, w: 200, h: 160, type: 'path', d: 'M0 0C20 40 40 40 60 0S100 40 100 80L50 100Z', vw: 100, vh: 100, stroke: '#ec9465', fill: '#f6e7dc', width: 3, rot: 12 },
  { ...base, id: 'photo1', z: 21, x: 100, y: 1130, w: 260, h: 260, type: 'image', src: 'photo', rot: 8 },
];

describe('the painter for phones', () => {
  let Skia: typeof SkiaApi;
  let supplies: Supplies;
  before(async () => {
    Skia = await startSkia();
    const fonts = Skia.TypefaceFontProvider.Make();
    for (const [name, folder] of Object.entries(FILES)) fonts.registerFont(Skia.Typeface.MakeFreeTypeFaceFromData(Skia.Data.fromBytes(readFileSync(new URL(`${folder}/${name}.ttf`, root))))!, name);
    const picture = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(photo));
    supplies = { fonts, image: () => picture };
  });

  const pixels = (png: Uint8Array) => Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(png))!.readPixels() as Uint8Array;

  /** How much of the page looks clearly different, in percent. */
  async function difference(template: string, elements: PageElement[]): Promise<number> {
    const sorted = [...elements].sort(byPaintOrder);
    const surface = Skia.Surface.Make(PAGE_W, PAGE_H)!;
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color('#ffffff'));
    canvas.drawPicture(paperPicture(templatePrims(template), supplies));
    canvas.drawPicture(pagePicture(sorted, undefined, supplies));
    surface.flush();
    const here = pixels(Uint8Array.from(surface.makeImageSnapshot().encodeToBytes()));
    const prims = [{ t: 'rect' as const, x: 0, y: 0, w: PAGE_W, h: PAGE_H, fill: '#ffffff' }, ...templatePrims(template), ...sorted.flatMap(elementPrims)];
    const there = pixels(await toPng(prims, { width: PAGE_W, height: PAGE_H, scale: 1 }, { load: async () => ({ mime: 'image/png', data: photo }) }));
    assert.equal(here.length, there.length);
    let far = 0;
    for (let i = 0; i < here.length; i += 4) if (Math.max(Math.abs(here[i]! - there[i]!), Math.abs(here[i + 1]! - there[i + 1]!), Math.abs(here[i + 2]! - there[i + 2]!)) > 60) far++;
    return (far / (here.length / 4)) * 100;
  }

  it('draws every kind of element like the server does', async () => {
    const off = await difference('ruled', PAGE);
    assert.ok(off < 0.4, `${off.toFixed(3)}% of the page differs`);
  });
  for (const template of ['dots', 'hexagon', 'monthly', 'habits', 'guitar', 'cornell']) {
    it(`draws the ${template} paper like the server does`, async () => {
      const off = await difference(template, []);
      assert.ok(off < 0.1, `${off.toFixed(3)}% of the page differs`);
    });
  }
});
