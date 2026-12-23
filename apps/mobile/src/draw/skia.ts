import { elementBounds, PAGE_H, PAGE_W, traceLine, traceOutline, type Box, type Id, type PageElement, type Prim, type StrokeElement } from '@frog/core';
import {
  BlendMode,
  FilterMode,
  MipmapMode,
  PaintStyle,
  PointMode,
  Skia,
  StrokeCap,
  StrokeJoin,
  type SkCanvas,
  type SkColor,
  type SkImage,
  type SkPaint,
  type SkPath,
  type SkPicture,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia';
import { family } from '@/lib/family';
import { primsOf } from './primsOf';

/** What pages need besides their elements. Both arrive a little later than the page itself. */
export interface Supplies {
  fonts: SkTypefaceFontProvider | null;
  image: (id: Id) => SkImage | null;
}

/** Draws once and keeps the result, which Skia can paint again and again at any zoom. */
export function record(area: Box, draw: (canvas: SkCanvas) => void): SkPicture {
  const recorder = Skia.PictureRecorder();
  draw(recorder.beginRecording(Skia.XYWHRect(area.x, area.y, area.w, area.h)));
  const picture = recorder.finishRecordingAsPicture();
  recorder.dispose();
  return picture;
}

const tones = new Map<string, SkColor>();
function tone(css: string): SkColor {
  let color = tones.get(css);
  if (!color) tones.set(css, (color = Skia.Color(css)));
  return color;
}

function using(set: (paint: SkPaint) => void, draw: (paint: SkPaint) => void): void {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  set(paint);
  draw(paint);
  paint.dispose();
}

interface Look {
  fill?: string;
  stroke?: string;
  sw?: number;
  dash?: number[];
  butt?: boolean;
  multiply?: boolean;
}

/** Fills first and outlines after it, like SVG does. */
function paint(look: Look, draw: (paint: SkPaint) => void): void {
  if (look.fill) {
    using((p) => {
      p.setColor(tone(look.fill!));
      if (look.multiply) p.setBlendMode(BlendMode.Multiply);
    }, draw);
  }
  if (look.stroke && look.sw) {
    using((p) => {
      p.setStyle(PaintStyle.Stroke);
      p.setColor(tone(look.stroke!));
      p.setStrokeWidth(look.sw!);
      p.setStrokeCap(look.butt ? StrokeCap.Butt : StrokeCap.Round);
      p.setStrokeJoin(StrokeJoin.Round);
      if (look.dash) p.setPathEffect(Skia.PathEffect.MakeDash(look.dash, 0));
      if (look.multiply) p.setBlendMode(BlendMode.Multiply);
    }, draw);
  }
}

/** Dotted paper is made of thousands of dots. Skia draws them much faster as points than as dashes. */
function drawDots(canvas: SkCanvas, p: Extract<Prim, { t: 'path' }>): void {
  const step = p.dash![0]! + p.dash![1]!;
  const dots: { x: number; y: number }[] = [];
  for (const [, from, y, to] of p.d.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)/g)) {
    for (let x = Number(from); x <= Number(to); x += step) dots.push({ x, y: Number(y) });
  }
  paint({ stroke: p.stroke, sw: p.sw }, (look) => canvas.drawPoints(PointMode.Points, dots, look));
}

function drawText(canvas: SkCanvas, p: Extract<Prim, { t: 'text' }>, fonts: SkTypefaceFontProvider): void {
  const style = { color: tone(p.fill), fontFamilies: [family(p.font, p.weight), 'DMSans_400Regular'], fontSize: p.size, letterSpacing: p.spacing };
  const words = Skia.ParagraphBuilder.Make({ textStyle: style }, fonts).pushStyle(style).addText(p.text).build();
  words.layout(100_000);
  const natural = words.getMaxIntrinsicWidth();
  const width = p.w ?? natural;
  canvas.save();
  canvas.translate(p.anchor === 'middle' ? p.x - width / 2 : p.anchor === 'end' ? p.x - width : p.x, p.y - (words.getLineMetrics()[0]?.baseline ?? p.size));
  if (p.w && natural) canvas.scale(p.w / natural, 1);
  words.paint(canvas, 0, 0);
  canvas.restore();
  words.dispose();
}

export function drawPrims(canvas: SkCanvas, prims: Prim[], supplies: Supplies): void {
  for (const p of prims) {
    switch (p.t) {
      case 'rect': {
        const r = p.r ?? 0;
        if (p.shadow) {
          using(
            (look) => look.setColor(tone('rgba(25, 58, 48, 0.1)')),
            (look) => canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(p.x, p.y + 5, p.w, p.h), r, r), look),
          );
        }
        paint(p, (look) => canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(p.x, p.y, p.w, p.h), r, r), look));
        break;
      }
      case 'ellipse':
        paint(p, (look) => canvas.drawOval(Skia.XYWHRect(p.cx - p.rx, p.cy - p.ry, p.rx * 2, p.ry * 2), look));
        break;
      case 'path': {
        if (p.dash && p.dash[0]! < 0.1) {
          drawDots(canvas, p);
          break;
        }
        const path = Skia.Path.MakeFromSVGString(p.d);
        if (!path) break;
        paint(p, (look) => canvas.drawPath(path, look));
        path.dispose();
        break;
      }
      case 'text':
        if (supplies.fonts) drawText(canvas, p, supplies.fonts);
        break;
      case 'image': {
        const image = supplies.image(p.src);
        if (image) canvas.drawImageRectOptions(image, Skia.XYWHRect(0, 0, image.width(), image.height()), Skia.XYWHRect(p.x, p.y, p.w, p.h), FilterMode.Linear, MipmapMode.Linear);
        break;
      }
      case 'group':
        canvas.save();
        canvas.translate(p.tx ?? 0, p.ty ?? 0);
        if (p.rot) canvas.rotate(p.rot, p.cx ?? 0, p.cy ?? 0);
        if (p.sx !== undefined || p.sy !== undefined) canvas.scale(p.sx ?? 1, p.sy ?? p.sx ?? 1);
        drawPrims(canvas, p.children, supplies);
        canvas.restore();
        break;
    }
  }
}

/** Ink, finished or still being drawn. */
export function drawInk(canvas: SkCanvas, path: SkPath, ink: { tool: 'pen' | 'highlighter'; color: string; width: number }, outline: boolean): void {
  'worklet';
  const look = Skia.Paint();
  look.setAntiAlias(true);
  look.setColor(Skia.Color(ink.color));
  if (!outline) {
    look.setStyle(PaintStyle.Stroke);
    look.setStrokeWidth(ink.width);
    look.setStrokeCap(StrokeCap.Round);
    look.setStrokeJoin(StrokeJoin.Round);
  }
  if (ink.tool === 'highlighter') look.setBlendMode(BlendMode.Multiply);
  canvas.drawPath(path, look);
  look.dispose();
}

const paths = new WeakMap<number[], { width: number; path: SkPath }>();

/** Moving a stroke keeps its points, so many strokes can be dragged at once without tracing them again. */
function inkPath(el: StrokeElement): SkPath {
  const known = paths.get(el.points);
  if (known && (!el.pressure || known.width === el.width)) return known.path;
  const builder = Skia.PathBuilder.Make();
  if (el.pressure) traceOutline(el.points, el.width, builder);
  else traceLine(el.points, 2, builder);
  const path = builder.detach();
  builder.dispose();
  paths.set(el.points, { width: el.width, path });
  return path;
}

const pictures = new WeakMap<PageElement, SkPicture>();

function pictureOf(el: PageElement, supplies: Supplies): SkPicture {
  const known = pictures.get(el);
  if (known) return known;
  const box = elementBounds(el);
  // Room for arrow heads, shadows, and letters that reach out of their line.
  const room = 20 + ('width' in el ? el.width * 3 : 'size' in el ? el.size : 0);
  const picture = record({ x: box.x - room, y: box.y - room, w: box.w + room * 2, h: box.h + room * 2 }, (canvas) => {
    if (el.type === 'stroke' && !el.rot) {
      canvas.translate(el.x, el.y);
      drawInk(canvas, inkPath(el), el, Boolean(el.pressure));
    } else drawPrims(canvas, primsOf(el), supplies);
  });
  const complete = el.type === 'image' ? supplies.image(el.src) !== null : el.type !== 'text' && el.type !== 'sticky' ? true : supplies.fonts !== null;
  if (complete) pictures.set(el, picture);
  return picture;
}

const PAPER: Box = { x: 0, y: 0, w: PAGE_W, h: PAGE_H };

/** Everything on a page, except for the element someone is typing in. */
export const pagePicture = (elements: PageElement[], hidden: Id | undefined, supplies: Supplies): SkPicture =>
  record(PAPER, (canvas) => {
    for (const el of elements) if (el.id !== hidden) canvas.drawPicture(pictureOf(el, supplies));
  });

export const paperPicture = (prims: Prim[], supplies: Supplies): SkPicture => record(PAPER, (canvas) => drawPrims(canvas, prims, supplies));
