import { diagramElements, seedElements, type DiagramItem, type Seed } from './draft';
import { fitText } from './elements';
import { colors, STICKY_COLORS } from './theme';
import type { Page, PageElement, TextElement } from './types';

const HAND_INK = '#264f40';
const LEAF = '#245740';

function words(value: string, x: number, y: number, options: Partial<TextElement> = {}): Seed {
  const size = options.size ?? 29;
  const font = options.font ?? 'hand';
  // Positions in the design are baselines, so step back up to the top of the line.
  const top = y - size * (font === 'hand' ? 1.06 : 1.1);
  const { id: _id, pageId: _page, z: _z, updatedAt: _at, ...seed } = fitText({
    id: '',
    pageId: '',
    z: 0,
    updatedAt: 0,
    type: 'text',
    text: value,
    x,
    y: Math.round(top * 10) / 10,
    w: 700,
    h: 0,
    font,
    size,
    weight: 700,
    color: colors.ink,
    auto: true,
    ...options,
  });
  return seed;
}

function marker(x: number, y: number, w: number, color: string): Seed {
  return { type: 'stroke', tool: 'highlighter', color, width: 17, x: x + 9, y, w: w - 18, h: 0, points: [0, 0, (w - 18) / 2, 0, w - 18, 0] };
}

function note(value: string, x: number, y: number, w: number, h: number, rot: number, color: string): Seed {
  return { type: 'sticky', text: value, x, y, w, h, rot, color, size: 26 };
}

function drawing(width: number, height: number, items: DiagramItem[], x: number, y: number, group: string): Seed[] {
  return diagramElements({ width, height, items }, x, y, width, group).map((el) => {
    const { id: _id, pageId: _page, z: _z, updatedAt: _at, ...seed } = el;
    return seed as Seed;
  });
}

const label = (x: number, y: number, value: string, align?: 'center'): DiagramItem => ({ shape: 'label', x, y, text: value, size: 25, color: HAND_INK, align });
const ray = (i: number): string => {
  const a = (Math.PI / 6) * i - Math.PI / 2;
  const at = (r: number) => `${(115 + Math.cos(a) * r).toFixed(1)} ${(67 + Math.sin(a) * r).toFixed(1)}`;
  return `M${at(46)}L${at(58)}`;
};

const PHOTOSYNTHESIS: DiagramItem[] = [
  { shape: 'path', d: Array.from({ length: 12 }, (_, i) => ray(i)).join(''), stroke: '#e8a028', width: 4 },
  { shape: 'ellipse', cx: 115, cy: 67, rx: 32, ry: 32, stroke: '#e8a028', fill: '#ffe68d', width: 4 },
  { shape: 'path', d: 'M230 205Q210 54 451 32Q424 250 230 205Z', stroke: LEAF, fill: '#b1d787', width: 3 },
  { shape: 'path', d: 'M187 246L431 50M251 192l7-72M288 165l4-77M331 131l4-59M264 182l84 6M304 151l84 8M343 119l66 5', stroke: LEAF, width: 3 },
  { shape: 'path', d: 'M138 173h66l-12 -9m12 9l-12 9', stroke: '#375867', width: 3 },
  { shape: 'path', d: 'M425 166q55 0 85-48l-16 3m16-3v16', stroke: '#375867', width: 3 },
  { shape: 'path', d: 'M175 73l55 38-17 1m17-1-5-15', stroke: '#375867', width: 3 },
  label(64, 156, 'CO₂ in'),
  label(475, 101, 'O₂ out'),
  label(55, 259, 'Water ↑'),
  label(181, 48, 'Light'),
];

const CELL: DiagramItem[] = [
  { shape: 'rect', x: 150, y: 24, w: 360, h: 236, stroke: LEAF, fill: '#b1d787', width: 5 },
  { shape: 'rect', x: 166, y: 40, w: 328, h: 204, stroke: '#5c8f4a', fill: '#eaf5dc', width: 3 },
  { shape: 'path', d: 'M262 74Q356 52 398 96Q424 160 368 206Q290 226 250 176Q232 112 262 74Z', stroke: '#6f93b8', fill: '#dbe8f6', width: 3 },
  { shape: 'ellipse', cx: 218, cy: 196, rx: 34, ry: 28, stroke: '#7a5ea8', fill: '#d7cef5', width: 3 },
  { shape: 'ellipse', cx: 224, cy: 198, rx: 10, ry: 9, stroke: '#7a5ea8', fill: '#9d84d5', width: 2 },
  { shape: 'ellipse', cx: 446, cy: 82, rx: 26, ry: 15, stroke: LEAF, fill: '#8cc152', width: 3 },
  { shape: 'ellipse', cx: 452, cy: 202, rx: 26, ry: 15, stroke: LEAF, fill: '#8cc152', width: 3 },
  { shape: 'path', d: 'M112 60h30M108 214h70M516 142h34M532 82h-54', stroke: '#375867', width: 3 },
  label(34, 68, 'Cell wall'),
  label(38, 222, 'Nucleus'),
  label(556, 150, 'Membrane'),
  label(538, 90, 'Chloroplast'),
  label(326, 148, 'Vacuole', 'center'),
];

const SPECTRUM: DiagramItem[] = [
  ...(['#7a5ea8', '#5b7fd0', '#4fa9b8', '#6db56a', '#d8c94a', '#ec9465', '#c2553f'] as const).map(
    (fill, i): DiagramItem => ({ shape: 'rect', x: 70 + i * 74, y: 214, w: 74, h: 26, stroke: fill, fill, width: 1 }),
  ),
  { shape: 'path', d: 'M70 18V206H592', stroke: '#375867', width: 3 },
  { shape: 'path', d: 'M74 120C96 40 120 24 146 60C168 96 186 176 240 188C330 200 400 196 452 180C484 166 500 84 520 74C544 66 556 160 588 192', stroke: '#2f8f4e', width: 4 },
  { shape: 'path', d: 'M74 146C100 98 128 86 158 56C186 34 200 78 222 112C244 156 270 186 330 196H588', stroke: '#ec9465', width: 4 },
  label(546, 70, 'Chlorophyll a'),
  label(222, 66, 'Chlorophyll b'),
  label(70, 272, 'Violet'),
  label(560, 272, 'Red'),
  label(312, 178, 'Green is reflected', 'center'),
];

const MITOCHONDRION: DiagramItem[] = [
  { shape: 'ellipse', cx: 330, cy: 146, rx: 196, ry: 104, stroke: '#a5533c', fill: '#ffcebd', width: 4 },
  { shape: 'path', d: 'M166 146C172 86 238 62 262 72C284 82 262 168 282 176C304 182 294 66 324 64C354 62 332 180 356 182C380 182 366 72 396 72C452 78 492 108 494 146C492 196 430 230 330 230C232 230 170 200 166 146Z', stroke: '#c2705a', fill: '#ffe4da', width: 3 },
  { shape: 'path', d: 'M64 92L134 122l-17 3m17-3-9-15M64 206L134 178l-17-5m17 5-10 14', stroke: '#375867', width: 3 },
  { shape: 'path', d: 'M530 122L600 92l-17-3m17 3-10 14M530 178L600 206l-9-15m9 15-17 2', stroke: '#375867', width: 3 },
  label(10, 84, 'Glucose'),
  label(10, 232, 'O₂ in'),
  label(604, 92, 'ATP'),
  label(604, 218, 'CO₂ + water'),
  label(404, 160, 'Matrix'),
];

interface Lesson {
  title: string;
  kicker: string;
  question: string;
  marker: string;
  markerWidth: number;
  drawing: DiagramItem[];
  heading: string;
  lines: string[];
  note: Seed;
}

const LESSONS: Lesson[] = [
  {
    title: 'Cell walls',
    kicker: 'BOTANY / LESSON 01',
    question: 'What keeps a plant standing without bones?',
    marker: '#ffe993',
    markerWidth: 232,
    drawing: CELL,
    heading: 'The big picture',
    lines: ['Cellulose fibers make the wall strong.', 'Water fills the vacuole and pushes out.', '→ firm cells hold the plant up'],
    note: note('Remember!\nAnimal cells have no wall.', 704, 524, 228, 150, -3, STICKY_COLORS[2]),
  },
  {
    title: 'Pigments',
    kicker: 'BOTANY / LESSON 02',
    question: 'Why do most leaves look green?',
    marker: '#ffcebd',
    markerWidth: 214,
    drawing: SPECTRUM,
    heading: 'The big picture',
    lines: ['Chlorophyll absorbs blue and red light.', 'Green light bounces back to our eyes.', '→ carotenoids show up in autumn'],
    note: note('Try this\nPress a leaf here and rub over it.', 704, 520, 228, 163, 3, STICKY_COLORS[1]),
  },
  {
    title: 'Photosynthesis',
    kicker: 'BOTANY / LESSON 03',
    question: 'How do plants turn light into stored energy?',
    marker: '#ffe993',
    markerWidth: 335,
    drawing: PHOTOSYNTHESIS,
    heading: 'The big picture',
    lines: ['Light powers the reaction.', 'Carbon dioxide + water', '→ glucose + oxygen'],
    note: note('Remember!\nThe oxygen comes from water.', 691, 517, 228, 163, 4, STICKY_COLORS[0]),
  },
  {
    title: 'Respiration',
    kicker: 'BOTANY / LESSON 04',
    question: 'How do cells get the energy back out?',
    marker: '#d7cef5',
    markerWidth: 262,
    drawing: MITOCHONDRION,
    heading: 'The big picture',
    lines: ['Mitochondria break glucose down.', 'Glucose + oxygen', '→ carbon dioxide + water + ATP'],
    note: note('Remember!\nPlants respire all day and all night.', 704, 517, 228, 163, -3, STICKY_COLORS[4]),
  },
];

function lessonSeeds(lesson: Lesson, group: string): Seed[] {
  return [
    words(lesson.kicker, 249, 65, { font: 'sans', size: 14, color: colors.muted }),
    marker(249, 129.5, lesson.markerWidth, lesson.marker),
    words(lesson.title, 248, 133, { size: 55 }),
    words(lesson.question, 248, 183),
    ...drawing(660, 290, lesson.drawing, 258, 209, group),
    words(lesson.heading, 248, 555, { size: 34 }),
    ...lesson.lines.map((l, i) => words(l, 248, 601 + i * 42.5)),
    lesson.note,
  ];
}

/** The example notebook every new account starts with. */
export function starterPages(now: number, newId: () => string): { page: Page; elements: PageElement[] }[] {
  return LESSONS.map((lesson, i) => {
    const page: Page = { id: newId(), title: lesson.title, template: 'dots', order: i + 1, createdAt: now, updatedAt: now };
    return { page, elements: seedElements(lessonSeeds(lesson, newId()), page.id, 1, now, newId) };
  });
}
