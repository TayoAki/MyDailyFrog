import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  byPaintOrder,
  clock,
  contentColumn,
  elementBounds,
  elementPrims,
  eraserHits,
  escapeXml,
  fitText,
  formatPath,
  freeSpace,
  isId,
  layoutDraft,
  layoutText,
  linePath,
  measure,
  newId,
  nextRun,
  outlinePath,
  packStroke,
  pageText,
  PAGE_H,
  PAGE_W,
  parsePath,
  pathBounds,
  pick,
  primsToSvg,
  scaleElement,
  starterPages,
  TEMPLATES,
  templatePrims,
  textRuns,
  timeAgo,
  timingLabel,
  wrap,
  type DraftBlock,
  type PageElement,
  type StrokeElement,
  type TextElement,
  type Timing,
} from '../src/index';

const base = { id: 'aaaaaa', pageId: 'p00000', z: 1, updatedAt: 0 };
const stroke = (points: number[], x = 0, y = 0): StrokeElement => ({ ...base, type: 'stroke', tool: 'pen', color: '#174e39', width: 4, x, y, w: 100, h: 0, points });
const words = (text: string, extra: Partial<TextElement> = {}): TextElement =>
  fitText({ ...base, type: 'text', text, x: 100, y: 100, w: 300, h: 0, font: 'hand', size: 29, weight: 400, color: '#193a30', ...extra });

describe('paths', () => {
  it('reads relative commands, shorthand curves and packed arc flags', () => {
    const d = formatPath(parsePath('M10 10h20v20l-5-5s10 10 20 0t5 5a5 5 0 0110 0z'));
    assert.match(d, /^M10 10L30 10L30 30L25 25C/);
    assert.ok(d.endsWith('Z'));
  });
  it('keeps what came before a mistake and drops the rest', () => {
    assert.equal(formatPath(parsePath('M0 0L10 10 L oops')), 'M0 0L10 10');
    assert.equal(formatPath(parsePath('url(javascript:alert(1))')), '');
  });
  it('measures curves, not control points', () => {
    const box = pathBounds(parsePath('M0 0Q50 100 100 0'))!;
    assert.ok(Math.abs(box.h - 50) < 1);
    assert.equal(box.w, 100);
  });
  it('turns an arc into a round curve', () => {
    const box = pathBounds(parsePath('M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50'))!;
    assert.ok(Math.abs(box.w - 100) < 1 && Math.abs(box.h - 100) < 1);
  });
});

describe('text', () => {
  it('wraps on words and never exceeds the width', () => {
    const lines = wrap('How do plants turn light into stored energy?', 200, 'hand', 29, 700);
    assert.ok(lines.length > 1);
    for (const l of lines) assert.ok(measure(l, 'hand', 29, 700) <= 200.5, l);
    assert.equal(lines.join(' '), 'How do plants turn light into stored energy?');
  });
  it('splits a word that is wider than the line', () => {
    assert.ok(wrap('Pneumonoultramicroscopicsilicovolcanoconiosis', 120, 'sans', 20).length > 2);
  });
  it('keeps blank lines', () => assert.deepEqual(wrap('a\n\nb', 100, 'sans', 16), ['a', '', 'b']));
  it('breaks text that has no spaces, such as Chinese', () => assert.ok(wrap('光合作用把光能变成化学能', 80, 'sans', 20).length >= 3));
  it('sends missing glyphs to a font that has them', () => {
    const runs = textRuns('→ glucose + oxygen', 'hand', 29, 700);
    assert.deepEqual(
      runs.map((r) => [r.text, r.font]),
      [
        ['→ ', 'sans'],
        ['glucose + oxygen', 'hand'],
      ],
    );
    assert.ok(runs[1]!.x > 15);
  });
  it('reserves an exact width for scripts that need a system font', () => {
    const [word, rest] = textRuns('φύλλο leaf', 'hand', 29);
    assert.equal(word!.w, rest!.x);
    assert.equal(rest!.w, undefined);
  });
  it('counts a joined emoji, a flag or a skin tone once', () => {
    for (const one of ['👩‍🔬', '🇧🇬', '👍🏽', '🌱']) assert.equal(measure(one, 'sans', 20), 20, one);
  });
  it('grows a box to fit its lines', () => {
    const one = layoutText('one', 300, 'hand', 29);
    const two = layoutText('one\ntwo', 300, 'hand', 29);
    assert.equal(two.height, one.height * 2);
  });
});

describe('ink', () => {
  it('draws a dot for a single tap', () => assert.match(linePath([5, 5]), /^M5 5L5\.01 5$/));
  it('stores strokes relative to their box', () => {
    const s = packStroke([100, 200, 150, 260, 120, 300], 2);
    assert.deepEqual([s.x, s.y, s.w, s.h], [100, 200, 50, 100]);
    assert.deepEqual(s.points, [0, 0, 50, 60, 20, 100]);
  });
  it('makes a closed outline that is wider where pressure is higher', () => {
    const light = pathBounds(parsePath(outlinePath([0, 0, 0.2, 50, 0, 0.2, 100, 0, 0.2], 10)))!;
    const heavy = pathBounds(parsePath(outlinePath([0, 0, 0.9, 50, 0, 0.9, 100, 0, 0.9], 10)))!;
    assert.ok(heavy.h > light.h * 1.5);
    assert.ok(Math.abs(heavy.w - (100 + heavy.h)) < 1.5, 'round caps reach past both ends');
  });
  it('erases only strokes the eraser crosses', () => {
    const line = stroke([0, 0, 100, 0], 50, 50);
    assert.ok(eraserHits(line, { x: 100, y: 0 }, { x: 100, y: 100 }, 8));
    assert.ok(!eraserHits(line, { x: 100, y: 80 }, { x: 100, y: 120 }, 8));
  });
});

describe('elements', () => {
  it('picks the top element, and only near the ink of a stroke', () => {
    const under = words('Under');
    const over = { ...stroke([0, 0, 100, 0], 100, 110), id: 'bbbbbb', z: 2 };
    assert.equal(pick([over, under], { x: 120, y: 111 })?.id, 'bbbbbb');
    assert.equal(pick([over, under], { x: 120, y: 130 })?.id, 'aaaaaa');
    assert.equal(pick([over, under], { x: 900, y: 900 }), null);
  });
  it('picks rotated boxes where they are drawn', () => {
    const el: PageElement = { ...base, type: 'image', src: 'x', x: 0, y: 0, w: 200, h: 20, rot: 90 };
    assert.ok(pick([el], { x: 100, y: 90 }));
    assert.equal(pick([el], { x: 10, y: 10 }), null);
  });
  it('scales strokes with their points', () => {
    const s = scaleElement({ ...stroke([0, 0, 100, 0]), h: 10 }, { x: 0, y: 0, w: 100, h: 10 }, { x: 10, y: 10, w: 200, h: 20 }) as StrokeElement;
    assert.deepEqual([s.x, s.w, s.points[2]], [10, 200, 200]);
  });
  it('escapes text and attributes in SVG', () => {
    const svg = primsToSvg(elementPrims(words('<script>"&')));
    assert.ok(!svg.includes('<script>'));
    assert.equal(escapeXml('a\u0000b'), 'ab');
  });
  it('lists words in reading order', () => {
    assert.equal(pageText([{ ...words('second'), y: 300 }, words('first'), stroke([0, 0])]), 'first\nsecond');
  });
});

describe('templates', () => {
  it('has 52 with unique ids and names, all inside the sheet', () => {
    assert.equal(TEMPLATES.length, 52);
    assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, 52);
    assert.equal(new Set(TEMPLATES.map((t) => t.name)).size, 52);
    for (const t of TEMPLATES) {
      for (const p of templatePrims(t.id)) {
        if (p.t === 'rect') assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= PAGE_W && p.y + p.h <= PAGE_H, `${t.id} box`);
        if (p.t === 'text') assert.ok(p.x >= 0 && p.y > 0 && p.x + measure(p.text, p.font, p.size, p.weight) <= PAGE_W && p.y <= PAGE_H, `${t.id} "${p.text}"`);
        if (p.t === 'path') assert.ok(!p.d.includes('NaN'), t.id);
      }
    }
  });
});

describe('starter notebook', () => {
  it('fills four pages with separate, editable parts', () => {
    const pages = starterPages(1, () => newId());
    assert.deepEqual(
      pages.map((p) => p.page.title),
      ['Cell walls', 'Pigments', 'Photosynthesis', 'Respiration'],
    );
    for (const { elements } of pages) {
      assert.ok(elements.length > 12);
      assert.ok(elements.every((e) => isId(e.id)));
      for (const e of elements) {
        const b = elementBounds(e);
        assert.ok(b.x > 0 && b.x + b.w < PAGE_W && b.y > 0 && b.y + b.h < 760, `${e.type} ${JSON.stringify(b)}`);
      }
      assert.deepEqual([...elements].sort(byPaintOrder), elements);
    }
  });
});

describe('drafts', () => {
  const blocks: DraftBlock[] = [
    { type: 'heading', text: '**Light** reactions' },
    { type: 'bullets', items: ['Water is split', 'Oxygen is released', 'ATP is made'] },
    { type: 'table', columns: ['Stage', 'Where'], rows: [['Light', 'Thylakoid'], ['Calvin', 'Stroma']] },
    { type: 'diagram', width: 600, height: 300, items: [{ shape: 'path', d: 'M0 0h100v100z', fill: '#b1d787' }, { shape: 'label', x: 10, y: 50, text: 'Leaf' }, { shape: 'arrow', x1: 300, y1: 100, x2: 100, y2: 50 }] },
    { type: 'question', text: 'Why does a plant need light?' },
    { type: 'source', title: 'Biology 2e', publisher: 'OpenStax', url: 'https://openstax.org' },
  ];
  it('stacks blocks without overlap and strips Markdown', () => {
    const column = contentColumn('dots');
    const [sheet, ...rest] = layoutDraft(blocks, column, 120, () => newId());
    assert.equal(rest.length, 0);
    const texts = sheet!.filter((s) => s.type === 'text');
    assert.equal(texts[0]!.text, 'Light reactions');
    assert.ok(texts.some((t) => t.link === 'https://openstax.org'));
    for (const s of sheet!) assert.ok(s.x >= column.x - 1 && s.x + s.w <= column.x + column.w + 60);
    const arrow = sheet!.find((s) => s.type === 'shape' && s.shape === 'arrow');
    assert.ok(arrow && arrow.type === 'shape' && arrow.flipX && arrow.flipY);
  });
  it('continues on another sheet when the page is full', () => {
    const long = Array.from({ length: 14 }, () => blocks).flat();
    const sheets = layoutDraft(long, contentColumn('dots'), 120, () => newId());
    assert.ok(sheets.length > 3);
    for (const s of sheets) for (const el of s) assert.ok(el.y + el.h <= PAGE_H - 40, `${el.type} at ${el.y}`);
  });
  it('finds room under existing content', () => {
    const column = contentColumn('dots');
    assert.equal(freeSpace([], column), column.top);
    assert.equal(freeSpace([{ ...words('x'), y: 400, h: 100 }], column), 534);
    assert.equal(freeSpace([{ ...words('x'), y: 1400, h: 100 }], column), null);
  });
});

describe('time', () => {
  const weekly: Timing = { repeat: 'weekly', weekday: 1, monthday: 1, minute: 540, timezone: 'America/New_York' };
  it('describes a schedule', () => assert.equal(timingLabel(weekly), 'Every Monday · 9:00 AM · New York'));
  it('runs at the local wall clock on both sides of a clock change', () => {
    // US clocks go forward on Sunday 8 March 2026.
    assert.equal(new Date(nextRun(weekly, Date.UTC(2026, 2, 1))!).toISOString(), '2026-03-02T14:00:00.000Z');
    assert.equal(new Date(nextRun(weekly, Date.UTC(2026, 2, 3))!).toISOString(), '2026-03-09T13:00:00.000Z');
  });
  it('uses the last day of short months', () => {
    const t: Timing = { ...weekly, repeat: 'monthly', monthday: 31, timezone: 'UTC' };
    assert.equal(new Date(nextRun(t, Date.UTC(2026, 1, 1))!).toISOString(), '2026-02-28T09:00:00.000Z');
  });
  it('skips weekends and ends one-time schedules', () => {
    const t: Timing = { ...weekly, repeat: 'weekdays', timezone: 'UTC' };
    assert.equal(new Date(nextRun(t, Date.UTC(2026, 0, 2, 10))!).getUTCDay(), 1);
    assert.equal(nextRun({ ...t, repeat: 'once', date: '2020-01-01' }), null);
  });
  it('writes short ages', () => {
    const now = new Date(2026, 11, 23, 15, 0).getTime();
    assert.equal(timeAgo(now - 5000, now), 'Just now');
    assert.equal(timeAgo(now - 2 * 3_600_000, now), '2h ago');
    assert.equal(timeAgo(now - 20 * 3_600_000, now), 'Yesterday');
    assert.equal(timeAgo(new Date(2026, 11, 12).getTime(), now), 'Dec 12');
    assert.equal(clock(134), '02:14');
  });
});
