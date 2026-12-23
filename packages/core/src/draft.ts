import { elementBounds, fitText, moveElement } from './elements';
import { round1, union, type Box } from './geometry';
import { formatPath, parsePath, pathBounds, transformPath } from './path';
import { measure } from './text';
import { colors, STICKY_COLORS } from './theme';
import { PAGE_H, type PageElement, type TextElement } from './types';

export type DiagramItem =
  | { shape: 'path'; d: string; stroke?: string; fill?: string; width?: number }
  | { shape: 'rect'; x: number; y: number; w: number; h: number; stroke?: string; fill?: string; width?: number }
  | { shape: 'ellipse'; cx: number; cy: number; rx: number; ry: number; stroke?: string; fill?: string; width?: number }
  | { shape: 'line' | 'arrow'; x1: number; y1: number; x2: number; y2: number; stroke?: string; width?: number }
  | { shape: 'label'; x: number; y: number; text: string; size?: number; color?: string; align?: 'left' | 'center' | 'right' };

export type DraftBlock =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'checklist'; items: string[] }
  | { type: 'question'; text: string }
  | { type: 'sticky'; text: string }
  | { type: 'table'; columns: string[]; rows: string[][] }
  | { type: 'diagram'; width: number; height: number; items: DiagramItem[] }
  | { type: 'source'; title: string; publisher?: string; url: string };

export interface Draft {
  /** Name for the page when the draft goes on a new one. */
  title: string;
  placement: 'this_page' | 'new_page';
  blocks: DraftBlock[];
}

/** An element that has no id or page yet. */
export type Seed = PageElement extends infer E ? (E extends PageElement ? Omit<E, 'id' | 'pageId' | 'z' | 'updatedAt'> : never) : never;

const BLANK = { id: '', pageId: '', z: 0, updatedAt: 0 };
const asElement = (seed: Seed): PageElement => ({ ...seed, ...BLANK }) as PageElement;
const asSeed = (el: PageElement): Seed => {
  const { id: _id, pageId: _page, z: _z, updatedAt: _at, ...seed } = el;
  return seed as Seed;
};

/** Models like to add Markdown marks. On paper they are only noise. */
export function plain(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();
}

function text(value: string, x: number, y: number, w: number, options: Partial<TextElement> = {}): TextElement {
  return fitText({
    ...BLANK,
    type: 'text',
    text: value,
    x,
    y,
    w,
    h: 0,
    font: 'hand',
    size: 29,
    weight: 400,
    color: colors.ink,
    ...options,
  });
}

export function safeColor<F extends string | undefined = undefined>(value: string | undefined, fallback?: F): string | F {
  return value && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : (fallback as F);
}

function diagramItem(item: DiagramItem, k: number, x: number, y: number, group: string): PageElement | null {
  const width = 'width' in item ? round1(Math.min(12, Math.max(1, item.width ?? 3)) * Math.max(0.6, k)) : 3;
  switch (item.shape) {
    case 'path': {
      const segments = transformPath(parsePath(item.d), k, k, x, y);
      const box = pathBounds(segments);
      if (!box) return null;
      const vw = Math.max(1, round1(box.w));
      const vh = Math.max(1, round1(box.h));
      const fill = safeColor(item.fill);
      return {
        ...BLANK,
        type: 'path',
        group,
        x: round1(box.x),
        y: round1(box.y),
        w: vw,
        h: vh,
        vw,
        vh,
        d: formatPath(transformPath(segments, 1, 1, -box.x, -box.y)),
        stroke: safeColor(item.stroke, fill ? undefined : '#245740'),
        fill,
        width,
      };
    }
    case 'rect':
    case 'ellipse': {
      const box =
        item.shape === 'rect'
          ? { x: item.x, y: item.y, w: item.w, h: item.h }
          : { x: item.cx - item.rx, y: item.cy - item.ry, w: item.rx * 2, h: item.ry * 2 };
      return {
        ...BLANK,
        type: 'shape',
        shape: item.shape,
        group,
        x: round1(x + box.x * k),
        y: round1(y + box.y * k),
        w: Math.max(1, round1(box.w * k)),
        h: Math.max(1, round1(box.h * k)),
        color: safeColor(item.stroke, '#245740'),
        fill: safeColor(item.fill),
        width,
      };
    }
    case 'line':
    case 'arrow':
      return {
        ...BLANK,
        type: 'shape',
        shape: item.shape,
        group,
        x: round1(x + Math.min(item.x1, item.x2) * k),
        y: round1(y + Math.min(item.y1, item.y2) * k),
        w: round1(Math.abs(item.x2 - item.x1) * k),
        h: round1(Math.abs(item.y2 - item.y1) * k),
        flipX: item.x2 < item.x1,
        flipY: item.y2 < item.y1,
        color: safeColor(item.stroke, '#375867'),
        width,
      };
    case 'label': {
      const value = plain(item.text);
      if (!value) return null;
      const size = round1(Math.min(44, Math.max(16, (item.size ?? 25) * k)));
      const widest = Math.max(...value.split('\n').map((l) => measure(l, 'hand', size, 400)));
      const w = Math.ceil(widest + 4);
      const left = item.align === 'center' ? w / 2 : item.align === 'right' ? w : 0;
      // Diagram labels are placed by their baseline, text boxes by their top edge.
      return text(value, round1(x + item.x * k - left), round1(y + item.y * k - size * 1.06), w, {
        size,
        auto: true,
        align: item.align === 'left' ? undefined : item.align,
        color: safeColor(item.color, '#264f40'),
        group,
      });
    }
  }
}

/** Turns a drawing into separate shapes and labels that stay grouped until someone edits one. */
export function diagramElements(
  diagram: { width: number; height: number; items: DiagramItem[] },
  x: number,
  y: number,
  width: number,
  group: string,
): PageElement[] {
  const k = Math.min(1.4, width / Math.max(1, diagram.width));
  const items = diagram.items.map((i) => diagramItem(i, k, x, y, group)).filter((e): e is PageElement => e !== null);
  // Labels always sit on top, whatever order the drawing came in.
  return [...items.filter((i) => i.type !== 'text'), ...items.filter((i) => i.type === 'text')];
}

function blockElements(block: DraftBlock, x: number, y: number, width: number, group: string): PageElement[] {
  switch (block.type) {
    case 'heading':
      return [text(plain(block.text), x, y, width, { size: 34, weight: 700 })];
    case 'text':
      return [text(plain(block.text), x, y, width)];
    case 'bullets': {
      const out: PageElement[] = [];
      let top = y;
      for (const item of block.items) {
        const el = text(plain(item), x + 30, top, width - 30);
        out.push({ ...BLANK, type: 'shape', shape: 'ellipse', group, x: x + 6, y: round1(top + 19), w: 7, h: 7, color: colors.primary, fill: colors.primary, width: 1 });
        out.push({ ...el, group });
        top += el.h + 4;
      }
      return out;
    }
    case 'checklist': {
      const out: PageElement[] = [];
      let top = y;
      for (const item of block.items) {
        const el = text(plain(item), x + 40, top, width - 40);
        out.push({ ...BLANK, type: 'shape', shape: 'rect', x, y: round1(top + 10), w: 22, h: 22, color: '#7f9688', width: 2 });
        out.push(el);
        top += el.h + 8;
      }
      return out;
    }
    case 'question': {
      const el = text(plain(block.text), x + 22, y + 14, width - 44, { weight: 700, group });
      return [
        { ...BLANK, type: 'shape', shape: 'rect', group, x, y, w: width, h: el.h + 28, color: '#e3e0d0', fill: colors.cream, width: 1.5 },
        el,
      ];
    }
    case 'sticky': {
      const w = 260;
      const probe = text(plain(block.text), 0, 0, w - 44, { size: 26 });
      return [{ ...BLANK, type: 'sticky', text: plain(block.text), x: x + width - w, y: y + 6, w, h: Math.max(150, probe.h + 44), size: 26, color: STICKY_COLORS[0], rot: 3 }];
    }
    case 'table': {
      const columns = Math.max(1, block.columns.length);
      const cw = width / columns;
      const out: PageElement[] = [];
      let top = y;
      [block.columns, ...block.rows].forEach((row, r) => {
        const cells = Array.from({ length: columns }, (_, c) =>
          text(plain(row[c] ?? ''), round1(x + c * cw + 12), top + 8, cw - 24, { size: 24, weight: r ? 400 : 700, group }),
        );
        const h = Math.max(...cells.map((c) => c.h)) + 16;
        out.push({ ...BLANK, type: 'shape', shape: 'rect', group, x, y: round1(top), w: width, h, color: '#b9cabe', fill: r ? undefined : colors.mint, width: 1.5 });
        out.push(...cells.filter((c) => c.text));
        top += h;
      });
      for (let c = 1; c < columns; c++) {
        out.push({ ...BLANK, type: 'shape', shape: 'line', group, x: round1(x + c * cw), y, w: 0, h: round1(top - y), color: '#b9cabe', width: 1.5 });
      }
      return out;
    }
    case 'diagram':
      return diagramElements(block, x, y, width, group);
    case 'source': {
      const label = [block.publisher, block.title].filter(Boolean).join(' · ');
      return [text(`Source: ${plain(label)}`, x, y, width, { font: 'sans', size: 17, color: colors.muted, link: block.url })];
    }
  }
}

const GAPS: Record<DraftBlock['type'], number> = {
  heading: 8,
  text: 18,
  bullets: 20,
  checklist: 20,
  question: 22,
  sticky: 24,
  table: 26,
  diagram: 28,
  source: 10,
};

export interface Column {
  x: number;
  w: number;
  top: number;
}

/** Where notes read best on each kind of paper. */
export function contentColumn(templateId: string): Column {
  if (templateId === 'cornell') return { x: 390, w: 700, top: 170 };
  if (templateId === 'margin') return { x: 210, w: 800, top: 110 };
  return { x: 248, w: 694, top: 110 };
}

const LAST_LINE = PAGE_H - 80;

/**
 * Lays a draft out from top to bottom and starts another sheet whenever one is full.
 * `newId` makes the ids that keep a drawing or table together.
 */
export function layoutDraft(blocks: DraftBlock[], column: Column, startY: number, newId: () => string): Seed[][] {
  const sheets: Seed[][] = [[]];
  let y = startY;
  for (const block of blocks) {
    let els = blockElements(block, column.x, 0, column.w, newId());
    let box = union(els.map(elementBounds));
    if (!box) continue;
    const roomLeft = LAST_LINE - y;
    // A drawing taller than a page is shrunk to fit instead of running off the sheet.
    if (block.type === 'diagram' && box.h > LAST_LINE - column.top) {
      const k = (LAST_LINE - column.top) / box.h;
      els = blockElements(block, column.x, 0, column.w * k, newId());
      box = union(els.map(elementBounds))!;
    }
    if (box.h > roomLeft && sheets.at(-1)!.length) {
      sheets.push([]);
      y = column.top;
    }
    // Text sits on its own line box, drawings and tables on what is really visible.
    const top = block.type === 'diagram' ? box.y : 0;
    sheets.at(-1)!.push(...els.map((el) => asSeed(moveElement(el, 0, y - top))));
    y += (block.type === 'diagram' ? box.h : box.y + box.h) + GAPS[block.type];
  }
  return sheets;
}

/** The first free line below everything on the page, or null when the page is full. */
export function freeSpace(elements: PageElement[], column: Column, needed = 160): number | null {
  const box: Box | null = union(elements.map(elementBounds));
  const y = box ? Math.max(column.top, box.y + box.h + 34) : column.top;
  return y + needed <= LAST_LINE ? Math.round(y) : null;
}

/** The title and marker line at the top of a fresh page, in the style of the starter notebook. */
export function pageHeading(title: string, column: Column, highlight = '#ffe993', kicker?: string): Seed[] {
  const size = 55;
  const heading = text(plain(title), column.x, column.top - 28, column.w, { size, weight: 700 });
  const lastLine = heading.y + heading.h - size * 0.62;
  const width = Math.min(column.w, measure(plain(title), 'hand', size, 700) + 14);
  const seeds: PageElement[] = [
    {
      ...BLANK,
      type: 'stroke',
      tool: 'highlighter',
      color: highlight,
      width: 18,
      x: column.x + 8,
      y: round1(lastLine),
      w: round1(width - 8),
      h: 0,
      points: [0, 0, round1((width - 8) / 2), 0, round1(width - 8), 0],
    },
    heading,
  ];
  if (kicker) seeds.unshift(text(kicker, column.x, column.top - 60, column.w, { font: 'sans', size: 14, weight: 700, color: colors.muted }));
  return seeds.map(asSeed);
}

/** Total height of laid-out seeds, for previews. */
export function seedBounds(seeds: Seed[]): Box | null {
  return union(seeds.map((s) => elementBounds(asElement(s))));
}

export function seedElements(seeds: Seed[], pageId: string, z: number, now: number, newId: () => string): PageElement[] {
  return seeds.map((s, i) => ({ ...s, id: newId(), pageId, z: z + i, updatedAt: now }) as PageElement);
}
