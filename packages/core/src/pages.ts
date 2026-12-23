import { contentColumn, freeSpace, layoutDraft, pageHeading, seedBounds, seedElements, type Draft } from './draft';
import { byPaintOrder, elementPrims } from './elements';
import type { Prim } from './prims';
import { template, templatePrims } from './templates';
import { PAGE_H, PAGE_W, type Id, type Page, type PageElement } from './types';

/** Everything on a page, back to front. Without paper, only what the person put there. */
export function pagePrims(templateId: string, elements: PageElement[], paper = true): Prim[] {
  const content = [...elements].sort(byPaintOrder).flatMap(elementPrims);
  if (!paper) return content;
  return [{ t: 'rect', x: 0, y: 0, w: PAGE_W, h: PAGE_H, fill: '#ffffff' }, ...templatePrims(templateId), ...content];
}

export const byOrder = (a: Page, b: Page): number => a.order - b.order || (a.id < b.id ? -1 : 1);

/** Evenly spaced positions for `count` new pages right after `afterId`, or at the end. */
export function ordersAfter(pages: Page[], afterId: Id | null, count = 1): number[] {
  const sorted = [...pages].sort(byOrder);
  const at = afterId ? sorted.findIndex((p) => p.id === afterId) : sorted.length - 1;
  const from = sorted[at]?.order ?? 0;
  const next = sorted[at + 1]?.order;
  const step = next === undefined ? 1 : (next - from) / (count + 1);
  return Array.from({ length: count }, (_, i) => from + step * (i + 1));
}

export function pageName(page: Pick<Page, 'title' | 'template'>, index?: number): string {
  return page.title || (index === undefined ? template(page.template).name : `Page ${index + 1}`);
}

/** Papers that leave room to write. Drafts never go on a planner or a music sheet. */
const WRITING = new Set(['blank', 'ruled', 'dots', 'square', 'cornell', 'margin']);

export interface PlacedDraft {
  /** New pages, already in the right place. */
  pages: Page[];
  elements: PageElement[];
  /** Where to take the reader. */
  pageId: Id;
}

/** Puts a draft below what is already on the page, or on fresh pages after it. */
export function placeDraft(
  draft: Draft,
  at: { page: Page | null; elements: PageElement[]; pages: Page[] },
  now: number,
  newId: () => string,
): PlacedDraft {
  const { page } = at;
  const paper = page && WRITING.has(page.template) ? page.template : 'blank';
  const column = contentColumn(paper);
  let first: PageElement[] = [];
  let sheets = null;

  if (page && draft.placement === 'this_page' && WRITING.has(page.template)) {
    const y = freeSpace(at.elements, column);
    if (y !== null) {
      const tried = layoutDraft(draft.blocks, column, y, newId);
      const box = seedBounds(tried[0]!);
      // A drawing taller than the space left would run off the sheet.
      if (box && box.y + box.h <= PAGE_H - 40) {
        const top = at.elements.reduce((z, el) => Math.max(z, el.z), 0) + 1;
        first = seedElements(tried[0]!, page.id, top, now, newId);
        sheets = tried.slice(1);
      }
    }
  }

  const heading = first.length ? [] : pageHeading(draft.title, column);
  if (!sheets) {
    const under = seedBounds(heading);
    sheets = layoutDraft(draft.blocks, column, (under ? under.y + under.h : column.top) + 30, newId);
  }
  const orders = ordersAfter(at.pages, page?.id ?? null, sheets.length);
  const pages = sheets.map((_, i): Page => ({
    id: newId(),
    title: i ? `${draft.title} (${i + 1})`.slice(0, 120) : draft.title.slice(0, 120),
    template: paper,
    order: orders[i]!,
    createdAt: now,
    updatedAt: now,
  }));
  const elements = sheets.flatMap((seeds, i) => seedElements(i ? seeds : [...heading, ...seeds], pages[i]!.id, 1, now, newId));
  return { pages, elements: [...first, ...elements], pageId: first.length ? page!.id : pages[0]!.id };
}
