/** Every page is a letter-ratio sheet measured in these units. */
export const PAGE_W = 1190;
export const PAGE_H = 1540;

export type Id = string;
export type Role = 'owner' | 'editor' | 'viewer';
export type LinkAccess = 'off' | 'view' | 'edit';

export type CoverArt = 'petals' | 'rays' | 'waves' | 'spiral' | 'beads';

export interface Cover {
  art: CoverArt;
  /** Rotation of the artwork, so two notebooks with the same art still differ. */
  turn: number;
  /** File id of an uploaded picture. It replaces the artwork. */
  image?: string;
}

export interface Page {
  id: Id;
  title: string;
  template: string;
  /** Position in the notebook. Fractions let a page move without renumbering the rest. */
  order: number;
  createdAt: number;
  updatedAt: number;
}

export type FontName = 'hand' | 'sans' | 'serif';
export type Weight = 400 | 700;
export type Align = 'left' | 'center' | 'right';

interface ElementBase {
  id: Id;
  pageId: Id;
  /** Paint order. Higher values are drawn on top. */
  z: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise, around the centre of the box. */
  rot?: number;
  /** Elements with the same group are selected and moved together. */
  group?: Id;
  updatedAt: number;
}

export interface StrokeElement extends ElementBase {
  type: 'stroke';
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  /** Flat list relative to (x, y): x, y pairs, or x, y, pressure triples. */
  points: number[];
  pressure?: boolean;
}

export interface TextElement extends ElementBase {
  type: 'text';
  text: string;
  font: FontName;
  size: number;
  weight: Weight;
  color: string;
  align?: Align;
  /** True while the box should hug its text. A manual resize turns it off. */
  auto?: boolean;
  link?: string;
}

export interface StickyElement extends ElementBase {
  type: 'sticky';
  text: string;
  color: string;
  size: number;
}

export type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'diamond' | 'star' | 'line' | 'arrow';

export interface ShapeElement extends ElementBase {
  type: 'shape';
  shape: ShapeKind;
  color: string;
  width: number;
  fill?: string;
  /** Lines and arrows run corner to corner. These say which corners. */
  flipX?: boolean;
  flipY?: boolean;
}

export interface PathElement extends ElementBase {
  type: 'path';
  /** SVG path data inside a vw × vh box, stretched to w × h. */
  d: string;
  vw: number;
  vh: number;
  stroke?: string;
  fill?: string;
  width: number;
}

export interface ImageElement extends ElementBase {
  type: 'image';
  /** File id. */
  src: string;
  alt?: string;
}

export type PageElement =
  | StrokeElement
  | TextElement
  | StickyElement
  | ShapeElement
  | PathElement
  | ImageElement;

export type ElementType = PageElement['type'];

export interface Person {
  id: Id;
  name: string;
  email: string;
}

export interface NotebookSummary {
  id: Id;
  title: string;
  cover: Cover;
  createdAt: number;
  /** Last change to the notebook or anything in it. */
  updatedAt: number;
  rev: number;
  role: Role;
  favorite: boolean;
  trashedAt: number | null;
  pageCount: number;
  shared: boolean;
  owner: { id: Id; name: string };
}

/** A change made on a device and sent to the server. */
export type Op =
  | { op: 'notebook'; title?: string; cover?: Cover; at: number }
  | { op: 'page'; page: Page }
  | { op: 'page.delete'; id: Id; at: number }
  | { op: 'element'; element: PageElement }
  | { op: 'element.delete'; id: Id; pageId: Id; at: number };

export interface Changes {
  rev: number;
  /** True when this is the whole notebook, not a difference. */
  full: boolean;
  notebook: NotebookSummary;
  pages: Page[];
  elements: PageElement[];
  deletedPages: Id[];
  deletedElements: Id[];
}
