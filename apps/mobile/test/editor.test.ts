import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { newId, type Page, type PageElement, type ShapeElement, type StrokeElement, type TextElement } from '@frog/core';
import { Notebook } from '../src/data/notebook';
import { Editor, type Touch } from '../src/editor/editor';
import { handlesOf } from '../src/editor/select';
import { setTools, useTools } from '../src/editor/tools';
import { clampView, fitView, homeView, revealView, zoomView } from '../src/editor/view';

const online = globalThis.fetch;
globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'));

const opened: Notebook[] = [];
after(async () => {
  await Promise.all(opened.map((n) => n.close()));
  globalThis.fetch = online;
});

const blank = (order = 1): Page => ({ id: newId(), title: '', template: 'dots', order, createdAt: 1, updatedAt: 1 });
const text = (over: Partial<TextElement> = {}): TextElement => ({ id: newId(), pageId: '', z: 1, x: 100, y: 100, w: 200, h: 42, updatedAt: 1, type: 'text', text: 'Chlorophyll', font: 'hand', size: 29, weight: 400, color: '#193a30', ...over });

async function start(elements: PageElement[] = [], scale = 1): Promise<Editor> {
  const [one, two] = [blank(1), blank(2)];
  const n = new Notebook(newId(), { base: 'http://nowhere', token: null });
  opened.push(n);
  await n.begin({ id: n.id, title: 'Test', cover: { art: 'petals', turn: 0 }, content: [{ page: one, elements: elements.map((el) => ({ ...el, pageId: one.id })) }, { page: two, elements: [] }] }, { id: 'me', name: 'Me' });
  return new Editor(n, () => scale, one.id);
}
const at = (x: number, y: number, over: Partial<Touch> = {}): Touch => ({ x, y, kind: 'mouse', pressure: 0.5, ...over });
function drag(e: Editor, path: [number, number][], over: Partial<Touch> = {}): 'tool' | 'pan' {
  const answer = e.down(at(...path[0]!, over));
  for (const p of path.slice(1)) e.moves([at(...p, over)]);
  e.up(at(...path.at(-1)!, over));
  return answer;
}
const typing = (e: Editor): string | null => e.state.editing?.type ?? null;
const tap = (e: Editor, x: number, y: number, over: Partial<Touch> = {}) => {
  e.down(at(x, y, over));
  e.up(at(x, y, over), false);
};

beforeEach(() => useTools.setState({ finger: true, eraser: 'stroke', shape: 'rect' }));

describe('ink', () => {
  it('draws with the chosen pen, and a stylus adds pressure', async () => {
    const e = await start();
    e.setTool('pen');
    const seen: number[] = [];
    e.paintInk = (s) => seen.push(s?.points.length ?? 0);
    drag(e, [[10, 10], [40, 20], [80, 60]]);
    drag(e, [[10, 100], [40, 100]], { kind: 'pen', pressure: 0.8 });
    const [mouse, pen] = e.elements as StrokeElement[];
    assert.equal(mouse!.pressure, undefined);
    assert.deepEqual([mouse!.x, mouse!.y, mouse!.x + mouse!.w, mouse!.y + mouse!.h], [10, 10, 80, 60]);
    assert.equal(pen!.pressure, true);
    assert.equal(pen!.points.length % 3, 0);
    assert.ok(seen.length > 4 && seen.at(-1) === 0, 'the live stroke is cleared at the end');
  });

  it('lets a finger scroll once a stylus was used', async () => {
    const e = await start();
    e.setTool('pen');
    assert.equal(drag(e, [[10, 10], [60, 60]], { kind: 'touch' }), 'tool');
    drag(e, [[10, 10], [60, 60]], { kind: 'pen' });
    assert.equal(drag(e, [[10, 10], [60, 60]], { kind: 'touch' }), 'pan');
    assert.equal(e.elements.length, 2);
  });

  it('drops a short stroke when a second finger lands', async () => {
    const e = await start();
    e.setTool('pen');
    e.down(at(10, 10, { kind: 'touch' }));
    e.moves([at(30, 30, { kind: 'touch' })]);
    e.cancel();
    assert.equal(e.elements.length, 0);
  });

  it('erases whole strokes or only parts, as one step to undo', async () => {
    const e = await start();
    e.setTool('pen');
    drag(e, [[0, 100], [100, 100], [200, 100]]);
    drag(e, [[0, 200], [100, 200], [200, 200]]);
    e.setTool('eraser');
    drag(e, [[100, 80], [100, 220]]);
    assert.equal(e.elements.length, 0);
    e.undo();
    assert.equal(e.elements.length, 2);
    setTools({ eraser: 'part' });
    drag(e, [[100, 80], [100, 120], [100, 220]]);
    assert.equal(e.elements.length, 4);
    e.undo();
    assert.equal(e.elements.length, 2);
  });
});

describe('selecting', () => {
  it('selects, drags in one step, and clears on empty paper', async () => {
    const e = await start([text()]);
    drag(e, [[120, 120], [150, 130], [180, 160]]);
    assert.deepEqual([e.elements[0]!.x, e.elements[0]!.y], [160, 140]);
    assert.equal(e.state.selection.length, 1);
    e.undo();
    assert.equal(e.elements[0]!.x, 100);
    tap(e, 600, 600);
    assert.equal(e.state.selection.length, 0);
  });

  it('goes from a group to its part and then to its text', async () => {
    const e = await start([text({ group: 'group-1' }), text({ group: 'group-1', y: 300 })]);
    tap(e, 120, 120);
    assert.equal(e.state.selection.length, 2);
    assert.ok(e.grouped);
    tap(e, 120, 120);
    assert.equal(e.state.selection.length, 1);
    assert.equal(typing(e), null);
    tap(e, 120, 120);
    assert.equal(typing(e), 'text');
  });

  it('collects what a marquee touches and adds with shift', async () => {
    const e = await start([text(), text({ y: 300 }), text({ y: 700 })]);
    drag(e, [[60, 60], [400, 360]]);
    assert.equal(e.state.selection.length, 2);
    tap(e, 120, 720, { shift: true });
    assert.equal(e.state.selection.length, 3);
    tap(e, 120, 720, { shift: true });
    assert.equal(e.state.selection.length, 2);
  });

  it('moves the paper when a finger drags empty space', async () => {
    const e = await start([text()]);
    assert.equal(e.down(at(700, 700, { kind: 'touch' })), 'pan');
  });

  it('scales text from a corner, and wraps it from a side', async () => {
    const e = await start([text({ text: 'Light powers the reaction', w: 280, h: 43 })]);
    tap(e, 120, 120);
    drag(e, [[380, 143], [660, 186]]);
    const big = e.elements[0] as TextElement;
    assert.ok(Math.abs(big.size - 58) < 1.5, `size ${big.size}`);
    const side = handlesOf(e.selected()).find((h) => h.id === 'e')!;
    drag(e, [[side.x, side.y], [side.x - 300, side.y]]);
    const narrow = e.elements[0] as TextElement;
    assert.equal(narrow.size, big.size);
    assert.ok(narrow.h > big.h * 1.5 && narrow.w < big.w, 'wraps to more lines');
  });

  it('drags the end of a line without moving the other end', async () => {
    const e = await start();
    setTools({ shape: 'arrow' });
    e.setTool('shape');
    drag(e, [[300, 300], [100, 200]]);
    let arrow = e.elements[0] as ShapeElement;
    assert.deepEqual([arrow.flipX, arrow.flipY], [true, true]);
    drag(e, [[300, 300], [50, 400]]);
    arrow = e.elements[0] as ShapeElement;
    const ends = handlesOf([arrow]);
    assert.deepEqual([ends[0]!.x, ends[0]!.y, ends[1]!.x, ends[1]!.y], [50, 400, 100, 200]);
  });
});

describe('writing', () => {
  it('stores a text box with its first letter, as one step', async () => {
    const e = await start();
    e.setTool('text');
    tap(e, 300, 300);
    assert.equal(e.elements.length, 0);
    e.type('H');
    e.type('Hi');
    e.type('Hi there');
    assert.equal((e.elements[0] as TextElement).text, 'Hi there');
    tap(e, 700, 900);
    assert.equal(typing(e), null);
    e.undo();
    assert.equal(e.elements.length, 0);
    e.redo();
    assert.equal(e.elements.length, 1);
  });

  it('removes a box that was emptied', async () => {
    const e = await start([text()]);
    tap(e, 120, 120);
    tap(e, 120, 120);
    e.type('');
    e.finish();
    assert.equal(e.elements.length, 0);
    e.undo();
    assert.equal((e.elements[0] as TextElement).text, 'Chlorophyll');
  });

  it('puts a sticky note under the finger and opens it', async () => {
    const e = await start();
    e.setTool('sticky');
    tap(e, 400, 400);
    assert.equal(typing(e), 'sticky');
    e.type('Remember!');
    e.finish();
    assert.equal(e.elements.length, 1);
    assert.equal(e.state.tool, 'select');
  });
});

describe('arranging', () => {
  it('duplicates with a new group, restacks and pastes on another page', async () => {
    const e = await start([text({ group: 'group-1', z: 1 }), text({ group: 'group-1', z: 2, y: 200 }), text({ z: 3, y: 500 })]);
    tap(e, 120, 120);
    e.duplicate();
    const copies = e.selected();
    assert.equal(copies.length, 2);
    assert.equal(new Set(e.elements.map((el) => el.group)).size, 3);
    e.restack('back');
    assert.ok(e.selected().every((el) => el.z < 1));
    e.copy();
    e.step(1);
    assert.equal(e.elements.length, 0);
    await e.paste(null, async (_n, id) => id);
    assert.equal(e.elements.length, 2);
    assert.ok(e.elements.every((el) => el.pageId === e.page!.id));
  });
});

describe('the view', () => {
  const stage = { w: 1258, h: 877, top: 101, bottom: 40 };
  it('shows the page at full size on a desktop and fits the notes on a phone', () => {
    assert.deepEqual(homeView(stage, 'dots', []), { tx: 34, ty: 101, scale: 1 });
    const phone = { w: 390, h: 700, top: 16, bottom: 90 };
    const v = homeView(phone, 'dots', []);
    assert.ok(Math.abs(v.scale - 374 / 750) < 0.001);
    assert.ok(Math.abs(v.tx + (248 - 28) * v.scale - 8) < 0.6, 'the column starts at the margin');
    assert.ok(homeView(phone, 'week', []).scale < 0.33, 'a planner fits as a whole');
  });
  it('zooms around the fingers and stays on the paper', () => {
    const v = zoomView({ tx: 34, ty: 101, scale: 1 }, 2, 600, 400, stage, 0.3);
    assert.deepEqual(v, { tx: 600 - 566 * 2, ty: 400 - 299 * 2, scale: 2 });
    assert.equal(clampView({ tx: 34, ty: -9000, scale: 1 }, stage).ty, 877 - 40 - 1540);
  });
  it('scrolls only as far as needed', () => {
    const v = { tx: 34, ty: 101, scale: 1 };
    assert.deepEqual(revealView(v, { x: 300, y: 200, w: 200, h: 100 }, stage), v);
    assert.ok(revealView(v, { x: 300, y: 1200, w: 200, h: 100 }, stage).ty < -400);
  });
  it('zooms out for something that is too large to be seen at once', () => {
    const near = { tx: -600, ty: -400, scale: 3 };
    const box = { x: 220, y: 480, w: 480, h: 270 };
    const next = revealView(fitView(near, box, stage, 1), box, stage);
    assert.ok(next.scale > 1 && next.scale < 3, String(next.scale));
    assert.ok(next.tx + box.x * next.scale >= 0 && next.tx + (box.x + box.w) * next.scale <= stage.w, 'fits from left to right');
    assert.ok(next.ty + box.y * next.scale >= stage.top && next.ty + (box.y + box.h) * next.scale <= stage.h - stage.bottom, 'fits from top to bottom');
    assert.equal(fitView(near, { x: 0, y: 0, w: 1190, h: 1540 }, stage, 1).scale, 1, 'no further than usual');
    assert.equal(fitView({ ...near, scale: 0.6 }, { x: 0, y: 0, w: 1190, h: 1540 }, stage, 1).scale, 0.6, 'never zooms in');
    const small = { x: 300, y: 300, w: 60, h: 40 };
    assert.equal(fitView(near, small, stage, 1), near, 'leaves the zoom alone when it fits');
  });
});
