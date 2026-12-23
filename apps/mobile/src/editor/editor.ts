import {
  byOrder,
  caretBox,
  contains,
  cutStroke,
  elementBounds,
  eraserHits,
  extendStroke,
  fitSticky,
  intersects,
  lineHeight,
  moveElement,
  newId,
  packStroke,
  PAGE_W,
  pageText,
  pick,
  round1,
  selectionBounds,
  type Box,
  type Id,
  type Page,
  type PageElement,
  type Point,
  type ShapeElement,
  type StickyElement,
  type TextElement,
} from '@frog/core';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Notebook } from '@/data/notebook';
import { handleAt, onPaper, OUTLINE, refit, resize, spanned, type Handle } from './select';
import { currentColor, setTools, useTools, type Tool } from './tools';

export type Panel = 'pip' | 'voice';
export type Writable = TextElement | StickyElement;
type Preview = ReadonlyMap<Id, PageElement | null>;

export interface EditorState {
  pageId: Id | null;
  tool: Tool;
  selection: Id[];
  /** What is being changed right now. Drawn instead of what the notebook has, null hides an element. */
  preview: Preview;
  marquee: Box | null;
  /** The text box or note with the cursor in it. */
  editing: Writable | null;
  /** Something is being dragged, so whatever floats around it stays out of the way. */
  busy: boolean;
  panel: Panel | null;
}

/** A press on the paper, in page units. */
export interface Touch extends Point {
  kind: 'mouse' | 'touch' | 'pen';
  /** 0 to 1. */
  pressure: number;
  shift?: boolean;
  /** The other end of a stylus. */
  rubber?: boolean;
}

export interface LiveStroke {
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  points: number[];
  /** 3 when every sample has a pressure. */
  stride: 2 | 3;
}

type Press =
  | { kind: 'ink'; stroke: LiveStroke; since: number }
  | { kind: 'erase'; at: Point }
  | { kind: 'select'; from: Point; hit: PageElement | null; inside: boolean; start: PageElement[]; dragging: boolean }
  | { kind: 'resize'; handle: Handle; from: Box; grab: Point; start: PageElement[]; changed: boolean }
  | { kind: 'marquee'; from: Point; keep: Id[] }
  | { kind: 'shape'; from: Point; shape: ShapeElement | null }
  | { kind: 'place'; from: Point; to: Point; tool: 'text' | 'sticky' }
  | { kind: 'pan'; from: Point; hit: PageElement | null };

const NOTHING: Preview = new Map();
const NONE: PageElement[] = [];
/** Longer strokes go on as a new one, so no single change gets too large to send. */
const MAX_SAMPLES = 3000;

/** Copied elements, also for other notebooks. */
let clipboard: { notebook: Notebook; elements: PageElement[]; words: string; pastes: number } | null = null;

/**
 * What a person does on a page: picking tools, drawing, selecting, moving and typing.
 * It works in page units and knows nothing about screens, so both platforms share it.
 */
export class Editor {
  readonly store: StoreApi<EditorState>;
  /** Shows the stroke that is being drawn. Set by whatever draws the page. */
  paintInk: (stroke: LiveStroke | null) => void = () => {};
  /** Scrolls to something on the page, and with `whole` zooms out until it fits. Set by the stage. */
  reveal: (box: Box, whole?: boolean) => void = () => {};
  /** The middle of what can be seen. Set by the stage. */
  middle: () => Point = () => ({ x: PAGE_W / 2, y: 400 });
  /** Opens the address of a source. */
  openLink: (url: string) => void = () => {};

  /** Before which letter the cursor stands. Set by the open text box. */
  caret = 0;
  private press: Press | null = null;

  constructor(
    readonly notebook: Notebook,
    /** Screen units per page unit, right now. */
    private readonly scale: () => number,
    pageId: Id | null = null,
  ) {
    this.store = createStore<EditorState>(() => ({ pageId, tool: 'select', selection: [], preview: NOTHING, marquee: null, editing: null, busy: false, panel: null }));
  }

  get state(): EditorState {
    return this.store.getState();
  }
  private set(change: Partial<EditorState>): void {
    this.store.setState(change);
  }

  // The page

  get page(): Page | null {
    const { pages } = this.notebook.state;
    return pages.find((p) => p.id === this.state.pageId) ?? pages[0] ?? null;
  }

  get elements(): PageElement[] {
    const page = this.page;
    return (page && this.notebook.state.elements[page.id]) || NONE;
  }

  /** The elements with everything that is being changed right now. */
  drawn(): PageElement[] {
    return withPreview(this.elements, this.state.preview);
  }

  go(pageId: Id): void {
    if (pageId === this.page?.id && pageId === this.state.pageId) return;
    this.finish();
    this.set({ pageId, selection: [], preview: NOTHING, marquee: null, busy: false });
  }

  step(by: 1 | -1): void {
    const { pages } = this.notebook.state;
    const at = pages.findIndex((p) => p.id === this.page?.id);
    const next = [...pages].sort(byOrder)[at + by];
    if (next) this.go(next.id);
  }

  setTool(tool: Tool): void {
    this.finish();
    this.set({ tool, ...(tool === 'select' ? null : { selection: [] }) });
  }

  setPanel(panel: Panel | null): void {
    this.set({ panel });
  }

  // Selection

  selected(): PageElement[] {
    const ids = new Set(this.state.selection);
    return ids.size ? this.drawn().filter((el) => ids.has(el.id)) : NONE;
  }

  select(ids: Id[]): void {
    this.finish();
    this.set({ selection: ids, ...(ids.length ? { tool: 'select' as const } : null) });
  }

  selectAll(): void {
    this.select(this.elements.map((el) => el.id));
  }

  private groupOf(el: PageElement): Id[] {
    return el.group ? this.elements.filter((o) => o.group === el.group).map((o) => o.id) : [el.id];
  }

  // Presses

  /** Extra reach around things, because fingers are less exact than a mouse. */
  private slack(t: Pick<Touch, 'kind'>): number {
    return (t.kind === 'touch' ? 14 : t.kind === 'pen' ? 9 : 6) / this.scale();
  }
  private grip(t: Pick<Touch, 'kind'>): number {
    return (t.kind === 'touch' ? 24 : t.kind === 'pen' ? 16 : 11) / this.scale();
  }

  /** Starts whatever the tool does. Returns "pan" when the press should move the paper instead. */
  down(t: Touch): 'tool' | 'pan' {
    this.press = null;
    const wasEditing = this.finish();
    const { tool } = this.state;
    if (!this.notebook.canEdit || !this.page) {
      this.press = { kind: 'pan', from: t, hit: pick(this.elements, t, this.slack(t)) };
      return 'pan';
    }
    if (t.kind === 'pen' && useTools.getState().finger) setTools({ finger: false });
    const draws = t.kind !== 'touch' || useTools.getState().finger;

    if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
      if (!draws) {
        this.press = { kind: 'pan', from: t, hit: null };
        return 'pan';
      }
      if (tool === 'eraser' || t.rubber) {
        this.press = { kind: 'erase', at: t };
        this.set({ busy: true });
        this.erase(t, t);
        return 'tool';
      }
      this.press = { kind: 'ink', stroke: this.newStroke(tool, t), since: Date.now() };
      this.moves([t]);
      return 'tool';
    }
    if (tool === 'shape') {
      this.press = { kind: 'shape', from: t, shape: null };
      return 'tool';
    }
    if (tool === 'text' || tool === 'sticky') {
      // The first press outside a box only ends the typing in it.
      this.press = wasEditing ? { kind: 'pan', from: t, hit: null } : { kind: 'place', from: t, to: t, tool };
      return wasEditing ? 'pan' : 'tool';
    }
    return this.downSelect(t);
  }

  private downSelect(t: Touch): 'tool' | 'pan' {
    const selected = this.selected();
    const box = selectionBounds(selected);
    if (box) {
      const handle = handleAt(selected, t, this.grip(t), OUTLINE / this.scale());
      if (handle) {
        const at = corner(box, handle);
        this.press = { kind: 'resize', handle, from: box, grab: handle === 'start' || handle === 'end' ? { x: 0, y: 0 } : { x: at.x - t.x, y: at.y - t.y }, start: selected, changed: false };
        this.set({ busy: true });
        return 'tool';
      }
    }
    const hit = pick(this.elements, t, this.slack(t));
    const inside = Boolean(box && contains(box, t, 4 / this.scale()));
    if (t.shift && hit) {
      const group = this.groupOf(hit);
      const { selection } = this.state;
      const has = selection.includes(hit.id);
      this.set({ selection: has ? selection.filter((id) => !group.includes(id)) : [...selection, ...group] });
      this.press = { kind: 'select', from: t, hit: null, inside: false, start: this.selected(), dragging: false };
      return 'tool';
    }
    if (inside || hit) {
      if (!inside) this.set({ selection: this.groupOf(hit!) });
      this.press = { kind: 'select', from: t, hit, inside, start: this.selected(), dragging: false };
      return 'tool';
    }
    if (t.kind === 'touch') {
      this.press = { kind: 'pan', from: t, hit: null };
      return 'pan';
    }
    const keep = t.shift ? this.state.selection : [];
    this.set({ selection: keep });
    this.press = { kind: 'marquee', from: t, keep };
    return 'tool';
  }

  /** Goes on with the press. Browsers report several samples at once, which are drawn together. */
  moves(touches: Touch[]): void {
    const press = this.press;
    const t = touches.at(-1);
    if (!press || !t) return;
    const far = (from: Point, screen: number) => Math.hypot(t.x - from.x, t.y - from.y) * this.scale() > screen;
    const slip = t.kind === 'mouse' ? 3 : 7;

    switch (press.kind) {
      case 'ink': {
        let changed = false;
        for (const s of touches) changed = extendStroke(press.stroke.points, press.stroke.stride, s.x, s.y, s.pressure, 0.9 / Math.max(0.5, this.scale())) || changed;
        if (changed) this.paintInk(press.stroke);
        if (press.stroke.points.length / press.stroke.stride >= MAX_SAMPLES) {
          const last = press.stroke.points.slice(-press.stroke.stride);
          this.saveStroke(press.stroke);
          press.stroke = { ...press.stroke, points: last };
        }
        return;
      }
      case 'erase':
        for (const s of touches) {
          this.erase(press.at, s);
          press.at = s;
        }
        return;
      case 'select': {
        if (!press.dragging && !far(press.from, slip)) return;
        if (!press.dragging) {
          press.dragging = true;
          this.set({ busy: true });
        }
        let dx = t.x - press.from.x;
        let dy = t.y - press.from.y;
        if (t.shift) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        this.set({ preview: new Map(press.start.map((el) => [el.id, moveElement(el, dx, dy)])) });
        return;
      }
      case 'resize':
        press.changed = true;
        this.set({ preview: new Map(resize(press.start, press.from, press.handle, { x: t.x + press.grab.x, y: t.y + press.grab.y }, Boolean(t.shift)).map((el) => [el.id, el])) });
        return;
      case 'marquee': {
        const box = spanned('rect', press.from, t, false);
        const marquee = { x: box.x, y: box.y, w: box.w, h: box.h };
        const inside = this.elements.filter((el) => intersects(elementBounds(el), marquee)).flatMap((el) => this.groupOf(el));
        this.set({ marquee, selection: [...new Set([...press.keep, ...inside])] });
        return;
      }
      case 'shape': {
        if (!press.shape && !far(press.from, slip)) return;
        press.shape = this.newShape(press.from, t, Boolean(t.shift), press.shape?.id);
        this.set({ preview: new Map([[press.shape.id, press.shape]]), busy: true });
        return;
      }
      case 'place':
        press.to = t;
        return;
      case 'pan':
        return;
    }
  }

  /** Ends the press. `moved` is false for a tap that did not move the paper. */
  up(t: Touch, moved = true): void {
    const press = this.press;
    if (!press) return;
    switch (press.kind) {
      case 'ink': {
        const { points, stride } = press.stroke;
        // Smoothing lags a little behind. The end has to be where the pen was lifted.
        if (points.length > stride) points.push(t.x, t.y, ...(stride === 3 ? [points.at(-1)!] : []));
        this.press = null;
        this.saveStroke(press.stroke);
        return;
      }
      case 'select':
        this.press = null;
        if (press.dragging) this.keep();
        else if (press.inside) this.tapSelected(press.hit);
        return;
      case 'erase':
      case 'resize':
        this.press = null;
        this.keep();
        return;
      case 'marquee':
        this.press = null;
        this.set({ marquee: null });
        return;
      case 'shape': {
        this.press = null;
        const shape = press.shape ?? this.defaultShape(press.from);
        this.set({ preview: NOTHING, busy: false });
        this.add([shape]);
        return;
      }
      case 'place':
        this.press = null;
        this.place(press.tool, press.from, press.to);
        return;
      case 'pan':
        this.press = null;
        if (moved) return;
        if (press.hit?.type === 'text' && press.hit.link) this.openLink(press.hit.link);
        else if (this.state.selection.length) this.set({ selection: [] });
        return;
    }
  }

  /** A second finger landed or the system took over. Keeps a stroke that was clearly meant. */
  cancel(): void {
    const press = this.press;
    this.press = null;
    if (press?.kind === 'ink') {
      if (Date.now() - press.since > 400) this.saveStroke(press.stroke);
      else this.paintInk(null);
    }
    this.set({ preview: NOTHING, marquee: null, busy: false });
  }

  /** A second tap on a selection goes deeper: from a group to one part, then into its text. */
  private tapSelected(hit: PageElement | null): void {
    const { selection } = this.state;
    if (!hit) {
      this.set({ selection: [] });
      return;
    }
    const alone = selection.length === 1 && selection[0] === hit.id;
    if (alone && (hit.type === 'text' || hit.type === 'sticky')) this.write(hit);
    else if (!alone) {
      const group = this.groupOf(hit);
      const whole = group.length > 1 && group.length === selection.length && group.every((id) => selection.includes(id));
      this.set({ selection: whole ? [hit.id] : group });
    }
  }

  /** What the mouse is over, as a CSS cursor. */
  cursor(p: Point): string {
    const { tool } = this.state;
    if (!this.notebook.canEdit) return pick(this.elements, p, this.slack({ kind: 'mouse' }))?.type === 'text' ? 'default' : 'grab';
    if (tool !== 'select') return tool === 'text' ? 'text' : tool === 'eraser' ? ERASER_CURSOR : 'crosshair';
    const selected = this.selected();
    const box = selectionBounds(selected);
    const handle = handleAt(selected, p, this.grip({ kind: 'mouse' }), OUTLINE / this.scale());
    if (handle === 'start' || handle === 'end') return 'move';
    if (handle === 'e' || handle === 'w') return 'ew-resize';
    if (handle) return handle === 'nw' || handle === 'se' ? 'nwse-resize' : 'nesw-resize';
    if ((box && contains(box, p, 4 / this.scale())) || pick(this.elements, p, this.slack({ kind: 'mouse' }))) return 'move';
    return 'default';
  }

  // Making things

  private top(): number {
    return this.elements.reduce((z, el) => Math.max(z, el.z), 0);
  }

  private base(box: Box): Pick<PageElement, 'id' | 'pageId' | 'z' | 'x' | 'y' | 'w' | 'h' | 'updatedAt'> {
    return { id: newId(), pageId: this.page!.id, z: this.top() + 1, x: round1(box.x), y: round1(box.y), w: round1(box.w), h: round1(box.h), updatedAt: 0 };
  }

  /** Puts something new on the page and selects it. */
  private add(elements: PageElement[]): void {
    this.notebook.edit({ elements });
    this.set({ tool: 'select', selection: elements.map((el) => el.id) });
  }

  private newStroke(tool: 'pen' | 'highlighter', t: Touch): LiveStroke {
    const { width } = useTools.getState()[tool];
    return { tool, color: currentColor(tool), width, points: [], stride: tool === 'pen' && t.kind === 'pen' ? 3 : 2 };
  }

  /** Adds a finished stroke. On phones it was drawn without this class noticing. */
  saveStroke(stroke: LiveStroke): Id | null {
    if (!stroke.points.length || !this.page || !this.notebook.canEdit) {
      this.paintInk(null);
      return null;
    }
    const packed = packStroke(stroke.points, stroke.stride);
    const base = this.base(packed);
    this.notebook.edit({ elements: [{ ...base, type: 'stroke', tool: stroke.tool, color: stroke.color, width: stroke.width, points: packed.points, pressure: stroke.stride === 3 || undefined }] });
    this.paintInk(null);
    return base.id;
  }

  private newShape(from: Point, to: Point, even: boolean, id?: Id): ShapeElement {
    const { shape, pen } = useTools.getState();
    const span = spanned(shape, from, to, even);
    const line = shape === 'line' || shape === 'arrow';
    return { ...this.base(span), ...span, w: line ? span.w : Math.max(8, span.w), h: line ? span.h : Math.max(8, span.h), ...(id ? { id } : null), type: 'shape', shape, color: currentColor('pen'), width: pen.width };
  }

  private defaultShape(at: Point): ShapeElement {
    const { shape } = useTools.getState();
    const [w, h] = shape === 'line' || shape === 'arrow' ? [180, 0] : shape === 'star' || shape === 'diamond' ? [140, 140] : [180, 130];
    const { x, y } = onPaper({ x: at.x - w / 2, y: at.y - h / 2, w, h });
    return this.newShape({ x, y }, { x: x + w, y: y + h }, false);
  }

  private place(tool: 'text' | 'sticky', from: Point, to: Point): void {
    const slack = this.slack({ kind: 'mouse' });
    if (tool === 'sticky') {
      const el: StickyElement = { ...this.base(onPaper({ x: from.x - 120, y: from.y - 40, w: 240, h: 170 })), type: 'sticky', text: '', color: currentColor('sticky'), size: 26 };
      this.add([el]);
      this.write(el);
      return;
    }
    const hit = pick(this.elements, from, slack);
    if (hit?.type === 'text' || hit?.type === 'sticky') {
      this.set({ tool: 'select', selection: [hit.id] });
      this.write(hit);
      return;
    }
    const { font, size, bold } = useTools.getState().text;
    // A tap makes a box that grows with its words, a drag sets its width.
    const wide = Math.abs(to.x - from.x) * this.scale() > 40;
    const x = Math.max(0, wide ? Math.min(from.x, to.x) : Math.min(PAGE_W - 184, from.x));
    const y = Math.max(0, from.y - lineHeight(font, size) / 2);
    const el = refit({
      ...this.base({ x, y, w: wide ? Math.max(60, Math.abs(to.x - from.x)) : size, h: 0 }),
      type: 'text',
      text: '',
      font,
      size,
      weight: bold ? 700 : 400,
      color: currentColor('pen'),
      auto: wide ? undefined : true,
    });
    // Nothing is stored until there is a first letter.
    this.set({ tool: 'select', selection: [el.id] });
    this.write(el);
  }

  // Typing

  write(el: Writable): void {
    if (!this.notebook.canEdit) return;
    this.caret = el.text.length;
    this.set({ editing: el, busy: false });
    this.reveal(el);
  }

  /** Keeps the place where someone types in sight. */
  follow(): void {
    const { editing } = this.state;
    if (editing) this.reveal(caretBox(editing, this.caret));
  }

  /** The words of the open box changed. */
  type(text: string): void {
    const { editing } = this.state;
    if (!editing) return;
    const next = editing.type === 'text' ? refit({ ...editing, text }) : fitSticky({ ...editing, text });
    this.caret += text.length - editing.text.length;
    this.set({ editing: next });
    this.follow();
    const known = this.elements.some((el) => el.id === next.id);
    if (text || known) this.notebook.edit({ elements: [next], key: `type:${next.id}` });
  }

  /** Closes the open text box. Returns whether there was one. */
  finish(): boolean {
    const { editing } = this.state;
    if (!editing) return false;
    this.set({ editing: null });
    if (editing.type === 'text' && !editing.text.trim()) {
      const known = this.elements.find((el) => el.id === editing.id);
      if (known) this.notebook.edit({ remove: [known], key: `type:${editing.id}` });
      this.set({ selection: [] });
    }
    return true;
  }

  // Changing things

  private erase(a: Point, b: Point): void {
    const radius = 9 / this.scale();
    const part = useTools.getState().eraser === 'part';
    let preview: Map<Id, PageElement | null> | null = null;
    for (const el of this.drawn()) {
      if (el.type !== 'stroke') continue;
      if (!part) {
        if (eraserHits(el, a, b, radius)) (preview ??= new Map(this.state.preview)).set(el.id, null);
        continue;
      }
      const pieces = cutStroke(el, a, b, radius, newId);
      if (!pieces) continue;
      preview ??= new Map(this.state.preview);
      preview.set(el.id, null);
      for (const p of pieces) preview.set(p.id, p);
    }
    if (preview) this.set({ preview });
  }

  /** Makes what was previewed real. */
  private keep(): void {
    const { preview } = this.state;
    const known = new Map(this.elements.map((el) => [el.id, el]));
    const elements: PageElement[] = [];
    const remove: PageElement[] = [];
    for (const [id, el] of preview) {
      if (el && el !== known.get(id)) elements.push(el);
      else if (!el && known.has(id)) remove.push(known.get(id)!);
    }
    // Both in one go, so there is no moment without either.
    if (elements.length || remove.length) this.notebook.edit({ elements, remove });
    this.set({ preview: NOTHING, busy: false });
  }

  /** Changes the selected elements. `run` returns the same element to leave it alone. */
  change(run: (el: PageElement) => PageElement, key?: string): void {
    const { editing } = this.state;
    if (editing) {
      const next = run(editing) as Writable;
      this.set({ editing: next });
      if (this.elements.some((el) => el.id === next.id)) this.notebook.edit({ elements: [next] });
      return;
    }
    const elements = this.selected().flatMap((el) => {
      const next = run(el);
      return next === el ? [] : [next];
    });
    this.notebook.edit({ elements, key: key && `${key}:${this.state.selection.join()}` });
  }

  recolor(color: string): void {
    this.change((el) => {
      if (el.type === 'image') return el;
      if (el.type === 'path') return el.stroke ? { ...el, stroke: color } : { ...el, fill: color };
      return { ...el, color };
    });
  }

  remove(): void {
    const remove = this.selected();
    if (!remove.length) return;
    this.notebook.edit({ remove });
    this.set({ selection: [] });
  }

  nudge(dx: number, dy: number): void {
    this.change((el) => moveElement(el, dx, dy), 'nudge');
  }

  /** Moves the selection above or below everything else, keeping its own order. */
  restack(to: 'front' | 'back'): void {
    const chosen = this.selected().sort((a, b) => a.z - b.z);
    const others = this.elements.filter((el) => !chosen.some((c) => c.id === el.id));
    const from = to === 'front' ? others.reduce((z, el) => Math.max(z, el.z), 0) + 1 : others.reduce((z, el) => Math.min(z, el.z), 1) - chosen.length;
    this.notebook.edit({ elements: chosen.map((el, i) => ({ ...el, z: from + i })) });
  }

  get grouped(): boolean {
    const [first, ...rest] = this.selected();
    return Boolean(first?.group) && rest.length > 0 && rest.every((el) => el.group === first!.group);
  }

  toggleGroup(): void {
    const group = this.grouped ? undefined : newId();
    this.change((el) => ({ ...el, group }));
  }

  private copies(source: PageElement[], dx: number, dy: number): PageElement[] {
    const groups = new Map<Id, Id>();
    const z = this.top() + 1;
    return [...source]
      .sort((a, b) => a.z - b.z)
      .map((el, i) => {
        if (el.group && !groups.has(el.group)) groups.set(el.group, newId());
        return { ...moveElement(el, dx, dy), id: newId(), pageId: this.page!.id, z: z + i, group: el.group && groups.get(el.group) };
      });
  }

  duplicate(): void {
    const source = this.selected();
    if (source.length) this.add(this.copies(source, 28, 28));
  }

  /** Remembers the selection and returns its words for the system's clipboard. */
  copy(): string | null {
    const elements = this.selected();
    if (!elements.length) return null;
    // Drawings have no words. A space takes their place, so older words are not pasted instead.
    const words = pageText(elements).replace(/\[Sticky note\] /g, '') || ' ';
    clipboard = { notebook: this.notebook, elements, words, pastes: 0 };
    return words;
  }

  /** Whether what was copied last came from here. */
  holds(words: string): boolean {
    return clipboard?.words === words;
  }

  /** Pastes what was copied, near `at` when given. `takeFile` brings a picture along from another notebook. */
  async paste(at: Point | null, takeFile: (from: Notebook, id: Id) => Promise<Id>): Promise<void> {
    if (!clipboard || !this.page || !this.notebook.canEdit) return;
    const { notebook, elements } = clipboard;
    const box = selectionBounds(elements)!;
    const samePage = elements[0]!.pageId === this.page.id;
    const shift = samePage ? ++clipboard.pastes * 28 : 0;
    const dx = at ? at.x - box.x - box.w / 2 : shift;
    const dy = at ? at.y - box.y - box.h / 2 : shift;
    let copies = this.copies(elements, dx, dy);
    if (notebook !== this.notebook) {
      const files = new Map<Id, Id>();
      for (const el of copies) if (el.type === 'image' && !files.has(el.src)) files.set(el.src, await takeFile(notebook, el.src));
      copies = copies.map((el) => (el.type === 'image' ? { ...el, src: files.get(el.src)! } : el));
    }
    this.finish();
    this.add(copies);
    this.reveal(selectionBounds(copies)!, true);
  }

  /** Text from elsewhere becomes a box. */
  pasteText(text: string, at = this.middle()): void {
    const words = text.replace(/\r\n?/g, '\n').trim().slice(0, 20_000);
    if (!words || !this.page || !this.notebook.canEdit) return;
    const { font, size, bold } = useTools.getState().text;
    const w = 694;
    const el = refit({ ...this.base({ x: Math.max(24, Math.min(PAGE_W - w - 24, at.x - w / 2)), y: at.y - 60, w, h: 0 }), type: 'text', text: words, font, size, weight: bold ? 700 : 400, color: currentColor('pen'), auto: true });
    this.finish();
    this.add([el]);
  }

  /** Adds a picture around `at`, or where the person is looking. */
  async addPicture(picture: { data: Uint8Array<ArrayBuffer>; type: string; width: number; height: number; name: string }, at = this.middle()): Promise<void> {
    if (!this.page || !this.notebook.canEdit) return;
    const src = newId();
    await this.notebook.addFile(src, picture.data, picture.type);
    const k = Math.min(1, 500 / picture.width, 640 / picture.height);
    const w = Math.max(24, picture.width * k);
    const h = Math.max(24, picture.height * k);
    this.finish();
    // Two pictures in the same spot would look like one.
    let [x, y] = [at.x - w / 2, at.y - h / 2];
    while (this.elements.some((el) => el.type === 'image' && Math.abs(el.x - x) < 8 && Math.abs(el.y - y) < 8)) [x, y] = [x + 26, y + 26];
    this.add([{ ...this.base(onPaper({ x, y, w, h })), type: 'image', src, alt: picture.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 200) || undefined }]);
  }

  // Undo

  undo(): void {
    this.travel(this.notebook.undo.bind(this.notebook));
  }
  redo(): void {
    this.travel(this.notebook.redo.bind(this.notebook));
  }
  private travel(run: () => { pageId: Id | null } | null): void {
    this.finish();
    const step = run();
    if (!step) return;
    const { pages } = this.notebook.state;
    if (step.pageId && step.pageId !== this.page?.id && pages.some((p) => p.id === step.pageId)) this.go(step.pageId);
    const ids = new Set(this.elements.map((el) => el.id));
    this.set({ selection: this.state.selection.filter((id) => ids.has(id)), preview: NOTHING });
  }
}

function corner(box: Box, handle: Handle): Point {
  return { x: handle.includes('w') ? box.x : box.x + box.w, y: handle.startsWith('n') ? box.y : handle.startsWith('s') ? box.y + box.h : box.y + box.h / 2 };
}

/** Puts previews in the place of what they replace, and new ones at the end. */
export function withPreview(elements: PageElement[], preview: Preview): PageElement[] {
  if (!preview.size) return elements;
  const known = new Set(elements.map((el) => el.id));
  const out = elements.flatMap((el) => {
    const next = preview.get(el.id);
    return next === undefined ? [el] : next ? [next] : [];
  });
  for (const [id, el] of preview) if (el && !known.has(id)) out.push(el);
  return out;
}

const ERASER_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><circle cx="11" cy="11" r="9" fill="#ffffffb0" stroke="#607269" stroke-width="1.5"/></svg>')}") 11 11, crosshair`;

/** Which colours suit the elements. */
export function paletteFor(elements: PageElement[]): 'pen' | 'highlighter' | 'sticky' {
  if (elements.length && elements.every((el) => el.type === 'sticky')) return 'sticky';
  if (elements.length && elements.every((el) => el.type === 'stroke' && el.tool === 'highlighter')) return 'highlighter';
  return 'pen';
}
