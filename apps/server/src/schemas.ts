import { isDay, isTemplate, isTimezone, PLAN_LIMITS, type Cover, type Op, type Page, type PageElement, type PlanItem, type PlanOp, type PlanRepeat } from '@frog/core';
import { z } from 'zod';

export const id = z.string().regex(/^[0-9A-Za-z_-]{6,64}$/, 'That id is not valid.');
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]{2,}$/, 'Enter a complete email address.');
export const title = z.string().trim().min(1, 'Give it a name.').max(120, 'Use 120 characters or fewer.');
const time = z.number().int().min(0);
const place = z.number().min(-20_000).max(20_000);
const size = z.number().min(0).max(20_000);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'That color is not valid.');
export const webUrl = z
  .string()
  .max(2000)
  .refine((v) => /^https?:\/\/[^\s]+$/i.test(v) && URL.canParse(v), 'That link is not valid.');

export const cover: z.ZodType<Cover> = z.object({
  art: z.enum(['petals', 'rays', 'waves', 'spiral', 'beads']),
  turn: z.number().min(-360).max(360),
  image: id.optional(),
});

export const page: z.ZodType<Page> = z.object({
  id,
  title: z.string().trim().max(120),
  template: z.string().refine(isTemplate, 'That page template does not exist.'),
  order: z.number(),
  createdAt: time,
  updatedAt: time,
});

const base = {
  id,
  pageId: id,
  z: z.number().min(-1e9).max(1e9),
  x: place,
  y: place,
  w: size,
  h: size,
  rot: z.number().min(-360).max(360).optional(),
  group: id.optional(),
  updatedAt: time,
};

export const element: z.ZodType<PageElement> = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('stroke'),
    tool: z.enum(['pen', 'highlighter']),
    color,
    width: z.number().min(0.2).max(200),
    points: z.array(place).min(2).max(24_000),
    pressure: z.boolean().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('text'),
    text: z.string().max(20_000),
    font: z.enum(['hand', 'sans', 'serif']),
    size: z.number().min(4).max(400),
    weight: z.union([z.literal(400), z.literal(700)]),
    color,
    align: z.enum(['left', 'center', 'right']).optional(),
    auto: z.boolean().optional(),
    link: webUrl.optional(),
  }),
  z.object({ ...base, type: z.literal('sticky'), text: z.string().max(20_000), color, size: z.number().min(4).max(400) }),
  z.object({
    ...base,
    type: z.literal('shape'),
    shape: z.enum(['rect', 'ellipse', 'triangle', 'diamond', 'star', 'line', 'arrow']),
    color,
    width: z.number().min(0).max(200),
    fill: color.optional(),
    flipX: z.boolean().optional(),
    flipY: z.boolean().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('path'),
    d: z.string().max(40_000).regex(/^[MLHVCSQTAZmlhvcsqtaz0-9eE\s,.+-]*$/, 'That drawing is not valid.'),
    vw: z.number().positive().max(20_000),
    vh: z.number().positive().max(20_000),
    stroke: color.optional(),
    fill: color.optional(),
    width: z.number().min(0).max(200),
  }),
  z.object({ ...base, type: z.literal('image'), src: id, alt: z.string().max(500).optional() }),
]);

export const op: z.ZodType<Op> = z.discriminatedUnion('op', [
  z.object({ op: z.literal('notebook'), title: title.optional(), cover: cover.optional(), at: time }),
  z.object({ op: z.literal('page'), page: page as z.ZodType<Page> }),
  z.object({ op: z.literal('page.delete'), id, at: time }),
  z.object({ op: z.literal('element'), element: element as z.ZodType<PageElement> }),
  z.object({ op: z.literal('element.delete'), id, pageId: id, at: time }),
]);

export const timing = z
  .object({
    repeat: z.enum(['once', 'daily', 'weekdays', 'weekly', 'monthly']),
    weekday: z.number().int().min(0).max(6),
    monthday: z.number().int().min(1).max(31),
    minute: z.number().int().min(0).max(1439),
    timezone: z.string().max(64).refine(isTimezone, 'That time zone is not known.'),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .refine((t) => t.repeat !== 'once' || t.date, 'Pick a date.');

export const day = z.string().refine(isDay, 'That day does not exist.');
const minuteOfDay = z.number().int().min(0).max(1439);
export const timezone = z.string().max(64).refine(isTimezone, 'That time zone is not known.');
export const localTime = z.object({ day, minute: minuteOfDay, timezone });

export const planRepeat: z.ZodType<PlanRepeat> = z.object({
  every: z.enum(['day', 'week', 'month', 'year']),
  gap: z.number().int().min(1).max(99),
  days: z.array(z.number().int().min(0).max(6)).max(7),
  until: day.nullable(),
});

export const planItem: z.ZodType<PlanItem> = z.object({
  id,
  title: z.string().trim().min(1, 'Give it a name.').max(PLAN_LIMITS.title),
  note: z.string().max(PLAN_LIMITS.note),
  date: day.nullable(),
  minute: minuteOfDay.nullable(),
  length: z.number().int().min(1).max(1440).nullable(),
  repeat: planRepeat.nullable(),
  skip: z.array(day).max(2000),
  check: z.boolean(),
  frog: z.boolean(),
  remind: z.number().int().min(0).max(10_080).nullable(),
  notebookId: id.nullable(),
  pageId: id.nullable(),
  order: z.number(),
  createdAt: time,
  updatedAt: time,
  ticks: z.record(z.union([z.literal('once'), day]), z.number().int().min(-9e15).max(9e15)).refine((t) => Object.keys(t).length <= 10_000, 'That was ticked off too often.'),
});

export const planOp: z.ZodType<PlanOp> = z.discriminatedUnion('op', [
  z.object({ op: z.literal('item'), item: planItem as z.ZodType<PlanItem> }),
  z.object({ op: z.literal('item.delete'), id, at: time }),
]);
