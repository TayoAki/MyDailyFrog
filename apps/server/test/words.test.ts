import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { bestFont, fontsIn } from '../src/installed';
import { toPdf } from '../src/pdf';
import { toPng } from '../src/render';
import { outline } from '../src/shape';
import { piecesOf, type Words } from '../src/words';

const line = (text: string, more: Partial<Words> = {}): Words => ({ t: 'text', x: 0, y: 50, text, font: 'hand', weight: 400, size: 40, fill: '#000000', ...more });

describe('words in exported pages', () => {
  it('puts words that are read from the right in order, with numbers still read from the left', async () => {
    const order = async (text: string) => (await piecesOf(line(text))).map((p) => p.text.trim()).filter(Boolean);
    assert.deepEqual(await order('Hello שלום 12:30 frog'), ['Hello', '12:30', 'שלום', 'frog']);
    assert.deepEqual(await order('هذا 2 و 10.5'), ['10.5', 'و', '2', 'هذا']);
  });

  it('joins Arabic letters', async () => {
    const apart = await Promise.all([...'سلام'].map((ch) => outline(ch, 'fallback400', true)));
    const joined = await outline('سلام', 'fallback400', true);
    assert.ok(joined.width < apart.reduce((sum, l) => sum + l.width, 0) * 0.8);
  });

  it('squeezes words into the room they have on the page', async () => {
    const pieces = await piecesOf(line('Ελλάδα 🐸 שלום', { x: 100, w: 300 }));
    assert.equal(pieces[0]!.words.x, 100);
    const last = pieces.at(-1)!.words;
    assert.ok(Math.abs(last.x + last.w! - 400) < 0.001);
  });

  it('shows an empty box for a letter that no font has', async () => {
    const size = { width: 60, height: 60, scale: 1 };
    const [nothing, box] = await Promise.all([toPng([], size), toPng([line('\u{10ffff}')], size)]);
    assert.ok(box.length > nothing.length);
  });

  it('keeps English words in a PDF as text, and only draws what needs it', async () => {
    const uses = async (text: string) => {
      const doc = await PDFDocument.load(await toPdf('Test', [{ prims: [line(text)], elements: [] }], async () => null));
      return ['Font', 'XObject'].filter((kind) => doc.getPage(0).node.Resources()!.lookup(PDFName.of(kind), PDFDict).keys().length);
    };
    assert.deepEqual(await uses('Good morning'), ['Font']);
    assert.deepEqual(await uses('سلام'), []);
    assert.deepEqual(await uses('Good 🐸'), ['Font', 'XObject']);
  });

  it('finds an installed font by the letters it has, then by its weight', async () => {
    const folder = path.join(path.dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
    const fonts = await fontsIn([folder, '/does/not/exist']);
    const file = (text: string, weight: 400 | 700) => path.basename(bestFont(fonts, text, weight)?.file ?? '');
    assert.equal(file('Ελλάδα', 400), 'DejaVuSans.ttf');
    assert.equal(file('Ελλάδα', 700), 'DejaVuSans-Bold.ttf');
    assert.equal(file('日本', 400), '');
  });
});
