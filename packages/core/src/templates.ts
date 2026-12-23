import type { Prim } from './prims';
import { PAGE_H as H, PAGE_W as W } from './types';

export type TemplateCategory = 'Basic' | 'Study' | 'Planning' | 'Music';
export const TEMPLATE_CATEGORIES: TemplateCategory[] = ['Basic', 'Study', 'Planning', 'Music'];

export interface Template {
  id: string;
  name: string;
  category: TemplateCategory;
  /** How much of the page width the picker sample shows. Fine patterns need a closer look. */
  sample: number;
  draw: () => Prim[];
}

const RULE = '#cfdad2';
const DOT = '#cedad0';
const ACCENT = '#dfa997';
const LABEL = '#607269';
const TITLE = '#193a30';
const TINT = '#f1f6ec';
const EDGE = 90;
const RIGHT = W - EDGE;
const BOTTOM = H - EDGE;

interface LabelStyle {
  size?: number;
  bold?: boolean;
  fill?: string;
  anchor?: 'start' | 'middle' | 'end';
}

class Sheet {
  prims: Prim[] = [];

  path(d: string, stroke = RULE, sw = 1.3, dash?: number[]): this {
    this.prims.push({ t: 'path', d, stroke, sw, dash });
    return this;
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke = RULE, sw = 1.3, dash?: number[]): this {
    return this.path(`M${x1} ${y1}L${x2} ${y2}`, stroke, sw, dash);
  }
  /** Evenly spaced horizontal lines. */
  rows(x1: number, x2: number, from: number, to: number, step: number, stroke = RULE, sw = 1.3): this {
    let d = '';
    for (let y = from; y <= to + 0.01; y += step) d += `M${x1} ${y}H${x2}`;
    return this.path(d, stroke, sw);
  }
  /** Evenly spaced vertical lines. */
  cols(y1: number, y2: number, from: number, to: number, step: number, stroke = RULE, sw = 1.3): this {
    let d = '';
    for (let x = from; x <= to + 0.01; x += step) d += `M${x} ${y1}V${y2}`;
    return this.path(d, stroke, sw);
  }
  /** A field of dots: each row is a dashed line whose dashes are only round caps. */
  dots(x1: number, y1: number, x2: number, y2: number, step: number, r = 1, color = DOT): this {
    let d = '';
    for (let y = y1; y <= y2 + 0.01; y += step) d += `M${x1} ${y}H${x2}`;
    return this.path(d, color, r * 2, [0.01, step - 0.01]);
  }
  box(x: number, y: number, w: number, h: number, options: { r?: number; fill?: string; stroke?: string; sw?: number } = {}): this {
    this.prims.push({ t: 'rect', x, y, w, h, r: options.r ?? 8, fill: options.fill, stroke: options.stroke ?? RULE, sw: options.sw ?? 1.5 });
    return this;
  }
  fill(x: number, y: number, w: number, h: number, fill = TINT, r = 8): this {
    this.prims.push({ t: 'rect', x, y, w, h, r, fill });
    return this;
  }
  circle(cx: number, cy: number, r: number, stroke = RULE, sw = 1.5, fill?: string): this {
    this.prims.push({ t: 'ellipse', cx, cy, rx: r, ry: r, stroke, sw, fill });
    return this;
  }
  label(x: number, y: number, text: string, style: LabelStyle = {}): this {
    this.prims.push({
      t: 'text',
      x,
      y,
      text,
      font: 'sans',
      weight: style.bold === false ? 400 : 700,
      size: style.size ?? 17,
      fill: style.fill ?? LABEL,
      anchor: style.anchor,
    });
    return this;
  }
  title(text: string, right?: string): this {
    this.prims.push({ t: 'text', x: EDGE, y: 128, text, font: 'serif', weight: 700, size: 40, fill: TITLE });
    if (right) this.label(RIGHT - 210, 126, right).line(RIGHT - 210 + 14 + right.length * 10, 130, RIGHT, 130);
    return this.line(EDGE, 158, RIGHT, 158, ACCENT, 2);
  }
  check(x: number, y: number, size = 24): this {
    return this.box(x, y, size, size, { r: 5, stroke: '#9fb4a6', sw: 1.8 });
  }
  /** A heading with ruled writing space under it. */
  block(x: number, y: number, w: number, h: number, text: string, step = 38): this {
    this.label(x, y + 16, text);
    if (h > step + 30) this.rows(x, x + w, y + 30 + step, y + h, step);
    return this;
  }
  /** A bordered cell with a label in its corner. */
  cell(x: number, y: number, w: number, h: number, text: string, tint = false): this {
    this.box(x, y, w, h, tint ? { fill: TINT } : {});
    return this.label(x + 16, y + 30, text);
  }
}

const sheet = (draw: (s: Sheet) => void) => (): Prim[] => {
  const s = new Sheet();
  draw(s);
  return s.prims;
};

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function isometric(s: Sheet): void {
  const step = 40;
  const rise = W / Math.sqrt(3);
  let d = '';
  for (let y = -rise; y <= H; y += step) d += `M0 ${y.toFixed(1)}L${W} ${(y + rise).toFixed(1)}`;
  for (let y = 0; y <= H + rise; y += step) d += `M0 ${y.toFixed(1)}L${W} ${(y - rise).toFixed(1)}`;
  s.path(d, RULE, 1).cols(0, H, 0, W, (step * Math.sqrt(3)) / 2, RULE, 1);
}

function hexagons(s: Sheet): void {
  const a = 26;
  const w = Math.sqrt(3) * a;
  let d = '';
  for (let row = 0; row * a * 1.5 < H + a * 2; row++) {
    const y = row * a * 1.5;
    for (let x = (row % 2) * (w / 2); x < W + w; x += w) {
      // Three sides per cell are enough: neighbours draw the rest.
      d += `M${(x - w / 2).toFixed(1)} ${(y + a / 2).toFixed(1)}V${(y - a / 2).toFixed(1)}L${x.toFixed(1)} ${(y - a).toFixed(1)}L${(x + w / 2).toFixed(1)} ${(y - a / 2).toFixed(1)}`;
    }
  }
  s.path(d, RULE, 1.2);
}

function staves(s: Sheet, options: { from: number; to: number; lines: number; gap: number; between: number; braces?: boolean }): number[] {
  const { from, to, lines, gap, between, braces } = options;
  const height = (lines - 1) * gap;
  const tops: number[] = [];
  for (let y = from; y + height <= to; y += height + between) tops.push(y);
  const d = tops.map((y) => Array.from({ length: lines }, (_, i) => `M${EDGE} ${y + i * gap}H${RIGHT}`).join('')).join('');
  s.path(d, '#a9bbb0', 1.4);
  if (!braces) s.path(tops.map((y) => `M${EDGE} ${y}V${y + height}M${RIGHT} ${y}V${y + height}`).join(''), '#a9bbb0', 1.8);
  return tops;
}

function clef(s: Sheet, y: number, gap: number): void {
  // A simple treble clef drawn around the second line from the bottom.
  const x = EDGE + 32;
  const g = gap;
  s.path(
    `M${x} ${y + g * 5}C${x - g} ${y + g * 5.4} ${x - g * 1.1} ${y + g * 4.4} ${x - g * 0.4} ${y + g * 4.5}M${x} ${y + g * 5}C${x + g * 0.8} ${y + g * 4} ${x - g * 0.6} ${y + g * 0.6} ${x} ${y - g * 0.6}C${x + g * 0.7} ${y - g * 1.4} ${x + g * 0.9} ${y + g * 0.6} ${x} ${y + g * 1.2}C${x - g * 1.7} ${y + g * 2.3} ${x - g * 1.5} ${y + g * 4.2} ${x + g * 0.2} ${y + g * 4}C${x + g * 1.6} ${y + g * 3.8} ${x + g * 1.2} ${y + g * 2} ${x} ${y + g * 2.2}C${x - g * 0.8} ${y + g * 2.4} ${x - g * 0.6} ${y + g * 3.3} ${x} ${y + g * 3.4}`,
    '#7f9688',
    2,
  );
}

const basic: Template[] = [
  { id: 'blank', name: 'Blank', category: 'Basic', sample: 1, draw: () => [] },
  { id: 'ruled', name: 'Ruled', category: 'Basic', sample: 0.42, draw: sheet((s) => s.rows(0, W, 120, H - 30, 40)) },
  { id: 'dots', name: 'Dot grid', category: 'Basic', sample: 0.3, draw: sheet((s) => s.dots(5, 5, W, H, 20)) },
  { id: 'square', name: 'Square', category: 'Basic', sample: 0.42, draw: sheet((s) => s.rows(0, W, 35, H, 35).cols(0, H, 35, W, 35)) },
  { id: 'isometric', name: 'Isometric', category: 'Basic', sample: 0.42, draw: sheet(isometric) },
  { id: 'narrow', name: 'Narrow ruled', category: 'Basic', sample: 0.42, draw: sheet((s) => s.rows(0, W, 110, H - 20, 30)) },
  { id: 'wide', name: 'Wide ruled', category: 'Basic', sample: 0.55, draw: sheet((s) => s.rows(0, W, 150, H - 30, 56)) },
  {
    id: 'margin',
    name: 'Ruled with margin',
    category: 'Basic',
    sample: 0.42,
    draw: sheet((s) => s.rows(0, W, 120, H - 30, 40).line(170, 0, 170, H, ACCENT, 2)),
  },
  { id: 'fine-dots', name: 'Fine dots', category: 'Basic', sample: 0.25, draw: sheet((s) => s.dots(7, 7, W, H, 14, 0.8)) },
  {
    id: 'graph',
    name: 'Graph paper',
    category: 'Basic',
    sample: 0.32,
    draw: sheet((s) => s.rows(0, W, 14, H, 14, '#dfe8e0', 0.8).cols(0, H, 14, W, 14, '#dfe8e0', 0.8).rows(0, W, 70, H, 70, '#b9cabe', 1.3).cols(0, H, 70, W, 70, '#b9cabe', 1.3)),
  },
  { id: 'hexagon', name: 'Hexagons', category: 'Basic', sample: 0.42, draw: sheet(hexagons) },
  {
    id: 'two-columns',
    name: 'Two columns',
    category: 'Basic',
    sample: 0.75,
    draw: sheet((s) => s.rows(EDGE, 565, 130, BOTTOM, 38).rows(625, RIGHT, 130, BOTTOM, 38).line(595, 92, 595, BOTTOM, ACCENT, 1.6)),
  },
  {
    id: 'three-columns',
    name: 'Three columns',
    category: 'Basic',
    sample: 0.75,
    draw: sheet((s) => {
      for (let i = 0; i < 3; i++) s.rows(EDGE + i * 345, EDGE + i * 345 + 320, 130, BOTTOM, 38);
      s.line(422, 92, 422, BOTTOM, ACCENT, 1.4).line(767, 92, 767, BOTTOM, ACCENT, 1.4);
    }),
  },
  {
    id: 'sketch',
    name: 'Sketch and notes',
    category: 'Basic',
    sample: 1,
    draw: sheet((s) => s.box(EDGE, 90, W - EDGE * 2, 690).rows(EDGE, RIGHT, 850, BOTTOM, 40)),
  },
];

const study: Template[] = [
  {
    id: 'cornell',
    name: 'Cornell',
    category: 'Study',
    sample: 1,
    draw: sheet((s) =>
      s
        .label(EDGE, 86, 'Topic')
        .label(RIGHT - 230, 86, 'Date')
        .line(0, 130, W, 130, ACCENT, 2)
        .rows(360, W, 178, 1220, 40)
        .line(350, 130, 350, 1250, ACCENT, 2)
        .label(EDGE, 172, 'Cues and questions')
        .line(0, 1250, W, 1250, ACCENT, 2)
        .label(EDGE, 1290, 'Summary')
        .rows(EDGE, RIGHT, 1340, 1500, 40),
    ),
  },
  {
    id: 'lecture',
    name: 'Lecture notes',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Lecture notes', 'Date').label(EDGE, 200, 'Course').line(EDGE + 80, 204, 560, 204).label(600, 200, 'Lecturer').line(690, 204, RIGHT, 204);
      s.rows(EDGE, 790, 270, 1180, 38).cell(830, 236, 270, 460, 'Key terms', true).cell(830, 720, 270, 460, 'Diagrams');
      s.label(EDGE, 1240, 'Questions to follow up').rows(EDGE, RIGHT, 1290, BOTTOM, 40);
    }),
  },
  {
    id: 'outline',
    name: 'Outline',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Outline');
      ['I', 'II', 'III', 'IV'].forEach((n, i) => {
        const y = 230 + i * 320;
        s.label(EDGE, y, `${n}.`, { size: 24, fill: TITLE }).line(EDGE + 50, y + 6, RIGHT, y + 6);
        ['A.', 'B.', 'C.'].forEach((m, j) => {
          const v = y + 70 + j * 78;
          s.label(EDGE + 60, v, m).line(EDGE + 100, v + 5, RIGHT, v + 5).line(EDGE + 140, v + 42, RIGHT, v + 42);
        });
      });
    }),
  },
  {
    id: 'vocabulary',
    name: 'Vocabulary',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Vocabulary').fill(EDGE, 190, W - EDGE * 2, 48);
      s.label(EDGE + 16, 221, 'Word').label(380, 221, 'Meaning').label(800, 221, 'Example');
      s.rows(EDGE, RIGHT, 316, BOTTOM, 78).line(364, 190, 364, 1408).line(784, 190, 784, 1408);
    }),
  },
  {
    id: 'flashcards',
    name: 'Flashcards',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      for (let i = 0; i < 8; i++) {
        const x = EDGE + (i % 2) * 515;
        const y = 90 + Math.floor(i / 2) * 342;
        s.box(x, y, 495, 322, { r: 18 }).label(x + 22, y + 36, i % 2 ? 'Answer' : 'Question').line(x + 22, y + 52, x + 473, y + 52, i % 2 ? RULE : ACCENT);
      }
    }),
  },
  {
    id: 'lab',
    name: 'Lab report',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Lab report', 'Date').block(EDGE, 196, 1010, 110, 'Aim').block(EDGE, 336, 1010, 150, 'Hypothesis').block(EDGE, 516, 490, 330, 'Materials').block(610, 516, 490, 330, 'Method');
      s.label(EDGE, 894, 'Results').box(EDGE, 914, 1010, 300).rows(EDGE, RIGHT, 974, 1200, 60).cols(914, 1214, EDGE + 202, RIGHT - 10, 202);
      s.block(EDGE, 1244, 1010, 206, 'Conclusion');
    }),
  },
  {
    id: 'reading',
    name: 'Reading notes',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Reading notes').label(EDGE, 204, 'Title').line(150, 208, 700, 208).label(730, 204, 'Pages').line(800, 208, RIGHT, 208);
      s.cell(EDGE, 246, 1010, 210, 'Main idea', true).block(EDGE, 490, 490, 440, 'Key points').block(610, 490, 490, 440, 'Quotes and page numbers').block(EDGE, 970, 1010, 220, 'My reaction').block(EDGE, 1230, 1010, 220, 'Still unclear');
    }),
  },
  {
    id: 'essay',
    name: 'Essay plan',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Essay plan', 'Due').cell(EDGE, 190, 1010, 120, 'Question').cell(EDGE, 330, 1010, 120, 'Thesis', true);
      ['First point', 'Second point', 'Third point'].forEach((t, i) => {
        const y = 480 + i * 250;
        s.block(EDGE, y, 600, 216, t).cell(730, y, 370, 220, 'Evidence');
      });
      s.block(EDGE, 1240, 1010, 210, 'Conclusion');
    }),
  },
  {
    id: 'concept',
    name: 'Concept map',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      const cx = W / 2;
      const cy = 770;
      const nodes = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        return [cx + Math.cos(a) * 380, cy + Math.sin(a) * 470] as const;
      });
      s.path(nodes.map(([x, y]) => `M${cx} ${cy}L${x.toFixed(0)} ${y.toFixed(0)}`).join(''), ACCENT, 2);
      s.circle(cx, cy, 150, '#9fb4a6', 2, TINT).label(cx, cy - 104, 'Main idea', { anchor: 'middle' });
      for (const [x, y] of nodes) s.circle(x, y, 118, RULE, 2, '#ffffff');
    }),
  },
  {
    id: 'timeline',
    name: 'Timeline',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Timeline').line(W / 2, 210, W / 2, BOTTOM, ACCENT, 3);
      for (let i = 0; i < 8; i++) {
        const y = 250 + i * 152;
        const left = i % 2 === 0;
        s.circle(W / 2, y, 12, ACCENT, 3, '#ffffff').line(left ? 535 : 655, y, left ? 583 : 607, y, ACCENT, 2);
        s.box(left ? EDGE : 655, y - 56, 445, 112).label(left ? EDGE + 16 : 671, y - 26, 'Date', { size: 14 });
      }
    }),
  },
  {
    id: 'formulas',
    name: 'Formula sheet',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Formula sheet');
      for (let i = 0; i < 10; i++) {
        const x = EDGE + (i % 2) * 515;
        const y = 196 + Math.floor(i / 2) * 254;
        s.box(x, y, 495, 236).label(x + 16, y + 30, 'Name', { size: 14 }).fill(x + 16, y + 46, 463, 84).label(x + 16, y + 160, 'When to use it', { size: 14 }).line(x + 16, y + 206, x + 479, y + 206);
      }
    }),
  },
  {
    id: 'kwl',
    name: 'Know, wonder, learned',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Topic');
      ['What I know', 'What I wonder', 'What I learned'].forEach((t, i) => {
        const x = EDGE + i * 343;
        s.fill(x, 190, 324, 54, i === 2 ? '#e0f2d3' : TINT).label(x + 18, 224, t).rows(x, x + 324, 300, BOTTOM, 42);
      });
    }),
  },
  {
    id: 'compare',
    name: 'Compare and contrast',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Compare and contrast').circle(420, 640, 330, '#9fb4a6', 2).circle(770, 640, 330, ACCENT, 2);
      s.label(260, 270, 'Only here', { anchor: 'middle' }).label(595, 270, 'Both', { anchor: 'middle' }).label(930, 270, 'Only here', { anchor: 'middle' });
      s.block(EDGE, 1040, 1010, 410, 'What this tells me');
    }),
  },
  {
    id: 'problems',
    name: 'Problem set',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Problem set', 'Due');
      for (let i = 0; i < 4; i++) {
        const y = 190 + i * 318;
        s.box(EDGE, y, 1010, 300).label(EDGE + 20, y + 36, `${i + 1}`, { size: 24, fill: TITLE }).dots(EDGE + 20, y + 70, RIGHT - 20, y + 280, 20);
        s.label(RIGHT - 270, y + 34, 'Answer', { size: 14 }).line(RIGHT - 210, y + 38, RIGHT - 20, y + 38);
      }
    }),
  },
  {
    id: 'storyboard',
    name: 'Storyboard',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      for (let i = 0; i < 6; i++) {
        const x = EDGE + (i % 2) * 515;
        const y = 90 + Math.floor(i / 2) * 460;
        s.box(x, y, 495, 290).rows(x, x + 495, y + 330, y + 410, 38);
      }
    }),
  },
  {
    id: 'revision',
    name: 'Exam revision',
    category: 'Study',
    sample: 1,
    draw: sheet((s) => {
      s.title('Exam revision', 'Exam').fill(EDGE, 190, 1010, 48).label(EDGE + 16, 221, 'Topic');
      ['Read', 'Notes', 'Practice', 'Confident'].forEach((t, i) => s.label(640 + i * 125, 221, t, { anchor: 'middle', size: 15 }));
      for (let i = 0; i < 18; i++) {
        const y = 250 + i * 66;
        for (let j = 0; j < 4; j++) s.check(628 + j * 125, y + 16);
      }
      s.rows(EDGE, RIGHT, 306, BOTTOM, 66);
    }),
  },
];

const planning: Template[] = [
  {
    id: 'checklist',
    name: 'Checklist',
    category: 'Planning',
    sample: 0.62,
    draw: sheet((s) => {
      s.rows(EDGE + 50, RIGHT, 156, BOTTOM, 58);
      for (let y = 124; y < BOTTOM; y += 58) s.check(EDGE, y);
    }),
  },
  {
    id: 'weekly',
    name: 'Weekly',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('This week', 'Week of');
      DAYS.forEach((day, i) => {
        const x = EDGE + (i % 2) * 515;
        const y = 190 + Math.floor(i / 2) * 318;
        s.box(x, y, 495, 300).label(x + 18, y + 34, day, { fill: TITLE }).rows(x + 18, x + 477, y + 86, y + 280, 40);
      });
      s.cell(605, 1144, 495, 300, 'Notes', true);
    }),
  },
  {
    id: 'daily',
    name: 'Daily plan',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Today', 'Date').label(EDGE, 206, 'Schedule');
      for (let i = 0; i < 16; i++) {
        const y = 256 + i * 78;
        const hour = 7 + i;
        s.label(EDGE, y, `${((hour + 11) % 12) + 1} ${hour < 12 ? 'AM' : 'PM'}`, { size: 14, bold: false }).line(EDGE + 70, y - 4, 610, y - 4);
      }
      s.cell(650, 190, 450, 250, 'Top three', true);
      for (let i = 0; i < 3; i++) s.check(668, 246 + i * 60);
      s.label(650, 490, 'To do');
      for (let i = 0; i < 9; i++) s.check(650, 516 + i * 54).line(690, 544 + i * 54, RIGHT, 544 + i * 54);
      s.cell(650, 1030, 450, 420, 'Notes');
    }),
  },
  {
    id: 'monthly',
    name: 'Monthly',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Month');
      const w = 1010 / 7;
      DAYS.forEach((d, i) => s.label(EDGE + w * (i + 0.5), 204, d.slice(0, 3), { anchor: 'middle' }));
      s.box(EDGE, 224, 1010, 960, { r: 4 }).rows(EDGE, RIGHT, 384, 1100, 160, RULE, 1.5).cols(224, 1184, EDGE + w, RIGHT - 10, w, RULE, 1.5);
      s.block(EDGE, 1220, 490, 230, 'Goals').block(610, 1220, 490, 230, 'Remember');
    }),
  },
  {
    id: 'habits',
    name: 'Habit tracker',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Habit tracker', 'Month');
      const step = 25;
      for (let i = 1; i <= 31; i++) s.label(322 + (i - 1) * step, 208, String(i), { size: 11, bold: false, anchor: 'middle' });
      for (let row = 0; row < 18; row++) {
        const y = 230 + row * 66;
        s.line(EDGE, y + 34, 296, y + 34);
        for (let i = 0; i < 31; i++) s.box(312 + i * step, y + 12, 20, 20, { r: 4, sw: 1.2 });
      }
    }),
  },
  {
    id: 'priorities',
    name: 'Priority matrix',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Priorities').label(355, 214, 'Urgent', { anchor: 'middle' }).label(855, 214, 'Not urgent', { anchor: 'middle' });
      const cells: [string, string][] = [
        ['Do first', '#e0f2d3'],
        ['Schedule', TINT],
        ['Delegate', TINT],
        ['Drop', '#ffffff'],
      ];
      cells.forEach(([t, fill], i) => {
        const x = EDGE + (i % 2) * 515;
        const y = 236 + Math.floor(i / 2) * 612;
        s.box(x, y, 495, 592, { fill, r: 12 }).label(x + 22, y + 40, t, { size: 20, fill: TITLE });
      });
    }),
  },
  {
    id: 'meeting',
    name: 'Meeting notes',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Meeting notes', 'Date').label(EDGE, 204, 'People').line(160, 208, RIGHT, 208).block(EDGE, 246, 1010, 210, 'Agenda').block(EDGE, 490, 1010, 480, 'Notes');
      s.block(EDGE, 1000, 1010, 130, 'Decisions').fill(EDGE, 1160, 1010, 46).label(EDGE + 16, 1190, 'Next step').label(700, 1190, 'Who').label(930, 1190, 'When');
      for (let i = 0; i < 4; i++) s.check(EDGE, 1224 + i * 58);
      s.rows(EDGE + 40, RIGHT, 1258, BOTTOM, 58);
    }),
  },
  {
    id: 'project',
    name: 'Project plan',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Project plan', 'Due').cell(EDGE, 190, 1010, 150, 'What done looks like', true).label(EDGE, 390, 'Steps');
      const w = 60;
      for (let i = 0; i < 12; i++) s.label(412 + i * w - 12, 390, `${i + 1}`, { size: 13, bold: false, anchor: 'middle' });
      s.box(EDGE, 408, 1010, 640, { r: 4 }).rows(EDGE, RIGHT, 472, 1040, 64).cols(408, 1048, 370, RIGHT - 10, w + 0.83).block(EDGE, 1090, 490, 360, 'Risks').block(610, 1090, 490, 360, 'People and links');
    }),
  },
  {
    id: 'kanban',
    name: 'Kanban',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Board');
      ['To do', 'Doing', 'Done'].forEach((t, i) => {
        const x = EDGE + i * 343;
        s.box(x, 190, 324, 1260, { r: 14, fill: i === 2 ? '#eef6e8' : '#fafbf8' }).label(x + 20, 230, t, { size: 20, fill: TITLE });
        for (let j = 0; j < 6; j++) s.box(x + 16, 254 + j * 196, 292, 180, { r: 10, fill: '#ffffff' });
      });
    }),
  },
  {
    id: 'goals',
    name: 'Goals',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Goals', 'By');
      for (let i = 0; i < 3; i++) {
        const y = 190 + i * 424;
        s.box(EDGE, y, 1010, 402, { r: 12 }).label(EDGE + 22, y + 38, `Goal ${i + 1}`, { size: 20, fill: TITLE }).line(EDGE + 22, y + 92, RIGHT - 22, y + 92);
        s.label(EDGE + 22, y + 136, 'Why it matters', { size: 15 }).rows(EDGE + 22, 560, y + 182, y + 380, 44).label(600, y + 136, 'Next steps', { size: 15 });
        for (let j = 0; j < 4; j++) s.check(600, y + 156 + j * 56).line(640, y + 184 + j * 56, RIGHT - 22, y + 184 + j * 56);
      }
    }),
  },
  {
    id: 'budget',
    name: 'Budget',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Budget', 'Month');
      ['Income', 'Planned', 'Spent', 'Left'].forEach((t, i) => s.cell(EDGE + i * 256, 190, 242, 120, t, i === 3));
      s.fill(EDGE, 340, 1010, 46).label(EDGE + 16, 370, 'Date').label(270, 370, 'What').label(760, 370, 'Category').label(980, 370, 'Amount');
      s.rows(EDGE, RIGHT, 430, BOTTOM, 44).line(254, 340, 254, 1442).line(744, 340, 744, 1442).line(964, 340, 964, 1442);
    }),
  },
  {
    id: 'meals',
    name: 'Meal plan',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Meal plan', 'Week of');
      ['Breakfast', 'Lunch', 'Dinner'].forEach((t, i) => s.label(368 + i * 190, 214, t, { anchor: 'middle' }));
      DAYS.forEach((d, i) => {
        const y = 236 + i * 174;
        s.label(EDGE, y + 86, d.slice(0, 3), { size: 20, fill: TITLE });
        for (let j = 0; j < 3; j++) s.box(280 + j * 190, y, 176, 158);
      });
      s.cell(870, 190, 230, 1262, 'Shopping', true);
      for (let i = 0; i < 20; i++) s.check(886, 244 + i * 58, 20).line(918, 266 + i * 58, 1084, 266 + i * 58);
    }),
  },
  {
    id: 'travel',
    name: 'Travel day',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Travel day', 'Date').cell(EDGE, 190, 495, 130, 'From', true).cell(605, 190, 495, 130, 'To', true).label(EDGE, 372, 'Plan');
      for (let i = 0; i < 9; i++) s.box(EDGE, 392 + i * 66, 120, 50).line(230, 440 + i * 66, 680, 440 + i * 66);
      s.cell(720, 352, 380, 300, 'Bookings').cell(720, 672, 380, 300, 'Where I am staying').block(EDGE, 1020, 490, 430, 'Things I noticed').cell(610, 1020, 490, 430, 'Sketch or ticket');
    }),
  },
  {
    id: 'journal',
    name: 'Journal',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Dear page', 'Date').label(EDGE, 206, 'Today felt');
      for (let i = 0; i < 5; i++) {
        const x = 230 + i * 62;
        const bend = (i - 2) * 5;
        s.circle(x, 200, 20, '#9fb4a6', 1.8).circle(x - 7, 195, 1.6, '#9fb4a6', 1.6).circle(x + 7, 195, 1.6, '#9fb4a6', 1.6).path(`M${x - 9} ${207 - bend / 3}Q${x} ${207 + bend} ${x + 9} ${207 - bend / 3}`, '#9fb4a6', 1.8);
      }
      s.rows(EDGE, RIGHT, 290, 1130, 42).cell(EDGE, 1180, 495, 270, 'Grateful for', true).cell(605, 1180, 495, 270, 'Tomorrow');
    }),
  },
  {
    id: 'year',
    name: 'Year at a glance',
    category: 'Planning',
    sample: 1,
    draw: sheet((s) => {
      s.title('Year at a glance');
      MONTHS.forEach((m, i) => {
        const x = EDGE + (i % 3) * 343;
        const y = 190 + Math.floor(i / 3) * 318;
        s.box(x, y, 324, 300).label(x + 18, y + 34, m, { fill: TITLE }).rows(x + 18, x + 306, y + 86, y + 280, 40);
      });
    }),
  },
];

const music: Template[] = [
  { id: 'music', name: 'Music', category: 'Music', sample: 0.75, draw: sheet((s) => void staves(s, { from: 120, to: BOTTOM, lines: 5, gap: 13, between: 70 })) },
  {
    id: 'piano',
    name: 'Piano',
    category: 'Music',
    sample: 0.75,
    draw: sheet((s) => {
      for (let y = 130; y + 190 <= BOTTOM; y += 270) {
        s.rows(EDGE, RIGHT, y, y + 52, 13, '#a9bbb0', 1.4).rows(EDGE, RIGHT, y + 136, y + 188, 13, '#a9bbb0', 1.4);
        s.path(`M${EDGE} ${y}V${y + 188}M${RIGHT} ${y}V${y + 188}M595 ${y}V${y + 188}`, '#a9bbb0', 1.8);
        s.path(`M${EDGE - 10} ${y}C${EDGE - 34} ${y + 30} ${EDGE - 6} ${y + 70} ${EDGE - 28} ${y + 94}C${EDGE - 6} ${y + 118} ${EDGE - 34} ${y + 158} ${EDGE - 10} ${y + 188}`, '#7f9688', 2.4);
      }
    }),
  },
  {
    id: 'lead',
    name: 'Lead sheet',
    category: 'Music',
    sample: 0.75,
    draw: sheet((s) => {
      s.title('Song', 'Key');
      for (const y of staves(s, { from: 250, to: BOTTOM, lines: 5, gap: 13, between: 100 })) {
        clef(s, y, 13);
        s.path([1, 2, 3].map((i) => `M${EDGE + (1010 / 4) * i} ${y}V${y + 52}`).join(''), '#a9bbb0', 1.6).line(EDGE, y + 88, RIGHT, y + 88, RULE, 1, [4, 6]);
      }
    }),
  },
  {
    id: 'guitar',
    name: 'Guitar tab',
    category: 'Music',
    sample: 0.75,
    draw: sheet((s) => {
      for (const y of staves(s, { from: 120, to: BOTTOM, lines: 6, gap: 18, between: 76 })) {
        ['T', 'A', 'B'].forEach((c, i) => s.label(EDGE + 24, y + 31 + i * 26, c, { size: 22, anchor: 'middle' }));
      }
    }),
  },
  {
    id: 'bass',
    name: 'Bass tab',
    category: 'Music',
    sample: 0.75,
    draw: sheet((s) => {
      for (const y of staves(s, { from: 120, to: BOTTOM, lines: 4, gap: 22, between: 80 })) {
        ['G', 'D', 'A', 'E'].forEach((c, i) => s.label(EDGE - 18, y + 6 + i * 22, c, { size: 15, anchor: 'middle' }));
      }
    }),
  },
  {
    id: 'chords',
    name: 'Chord boxes',
    category: 'Music',
    sample: 1,
    draw: sheet((s) => {
      s.title('Chords');
      for (let i = 0; i < 20; i++) {
        const x = EDGE + 34 + (i % 5) * 206;
        const y = 262 + Math.floor(i / 5) * 306;
        s.line(x - 10, y - 34, x + 130, y - 34).rows(x, x + 120, y, y + 180, 36, '#9fb4a6', 1.5).cols(y, y + 180, x, x + 120, 24, '#9fb4a6', 1.5).line(x, y, x + 120, y, '#7f9688', 5);
      }
    }),
  },
  {
    id: 'practice',
    name: 'Practice log',
    category: 'Music',
    sample: 1,
    draw: sheet((s) => {
      s.title('Practice log', 'Week of').fill(EDGE, 190, 1010, 48).label(EDGE + 16, 221, 'Day').label(260, 221, 'Minutes').label(400, 221, 'What I played').label(880, 221, 'Tempo');
      DAYS.forEach((d, i) => s.label(EDGE + 16, 300 + i * 100, d, { size: 16, bold: false }));
      s.rows(EDGE, RIGHT, 338, 938, 100).cols(190, 938, 244, 390, 140).line(864, 190, 864, 938);
      s.cell(EDGE, 976, 1010, 130, 'Goal for the week', true);
      staves(s, { from: 1160, to: BOTTOM, lines: 5, gap: 13, between: 58 });
    }),
  },
];

const everything = [...basic, ...study, ...planning, ...music];
const FEATURED = ['blank', 'ruled', 'dots', 'square', 'cornell', 'checklist', 'weekly', 'music', 'isometric'];

/** All page templates. The everyday ones come first. */
export const TEMPLATES: Template[] = [
  ...FEATURED.map((id) => everything.find((t) => t.id === id)!),
  ...everything.filter((t) => !FEATURED.includes(t.id)),
];

const byId = new Map(TEMPLATES.map((t) => [t.id, t]));
const drawn = new Map<string, Prim[]>();

export function template(id: string): Template {
  return byId.get(id) ?? byId.get('blank')!;
}

export function isTemplate(id: string): boolean {
  return byId.has(id);
}

export function templatePrims(id: string): Prim[] {
  const t = template(id);
  let prims = drawn.get(t.id);
  if (!prims) {
    prims = t.draw();
    drawn.set(t.id, prims);
  }
  return prims;
}
