import { clamp, round1 } from './geometry';

/**
 * The part of a path builder these functions need. Skia's PathBuilder has the same
 * methods, so a live stroke can be drawn straight into it on the UI thread.
 */
export interface PathSink {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  quadTo(cx: number, cy: number, x: number, y: number): unknown;
  cubicTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): unknown;
  close(): unknown;
}

/** A smooth line through the middle of the points. Draw it with round caps and joins. */
export function traceLine(points: number[], stride: number, sink: PathSink): void {
  'worklet';
  const n = Math.floor(points.length / stride);
  if (!n) return;
  sink.moveTo(points[0]!, points[1]!);
  if (n === 1) {
    sink.lineTo(points[0]! + 0.01, points[1]!);
    return;
  }
  for (let i = 1; i < n - 1; i++) {
    const x = points[i * stride]!;
    const y = points[i * stride + 1]!;
    const nx = points[(i + 1) * stride]!;
    const ny = points[(i + 1) * stride + 1]!;
    sink.quadTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  sink.lineTo(points[(n - 1) * stride]!, points[(n - 1) * stride + 1]!);
}

function radiusFor(width: number, pressure: number): number {
  'worklet';
  return (width / 2) * (0.3 + 1.1 * clamp(pressure, 0, 1));
}

function traceCap(
  sink: PathSink,
  x: number,
  y: number,
  nx: number,
  ny: number,
  r: number,
): void {
  'worklet';
  // Half circle from the point at +normal to the point at -normal, turning forwards.
  const k = 0.5523 * r;
  const fx = -ny;
  const fy = nx;
  sink.cubicTo(
    x + nx * r + fx * k,
    y + ny * r + fy * k,
    x + fx * r + nx * k,
    y + fy * r + ny * k,
    x + fx * r,
    y + fy * r,
  );
  sink.cubicTo(
    x + fx * r - nx * k,
    y + fy * r - ny * k,
    x - nx * r + fx * k,
    y - ny * r + fy * k,
    x - nx * r,
    y - ny * r,
  );
}

function traceRun(points: number[], radii: number[], from: number, to: number, sink: PathSink): void {
  'worklet';
  const count = to - from + 1;
  const lx: number[] = [];
  const ly: number[] = [];
  const rx: number[] = [];
  const ry: number[] = [];
  let nx = 0;
  let ny = -1;
  let firstNx = 0;
  let firstNy = -1;
  for (let i = from; i <= to; i++) {
    const a = Math.max(from, i - 1);
    const b = Math.min(to, i + 1);
    const dx = points[b * 3]! - points[a * 3]!;
    const dy = points[b * 3 + 1]! - points[a * 3 + 1]!;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0.0001) {
      // Normal on the left-hand side of the direction of travel.
      nx = dy / len;
      ny = -dx / len;
    }
    if (i === from) {
      firstNx = nx;
      firstNy = ny;
    }
    const x = points[i * 3]!;
    const y = points[i * 3 + 1]!;
    const r = radii[i]!;
    lx.push(x + nx * r);
    ly.push(y + ny * r);
    rx.push(x - nx * r);
    ry.push(y - ny * r);
  }
  const last = count - 1;
  sink.moveTo(lx[0]!, ly[0]!);
  for (let i = 1; i < last; i++) {
    sink.quadTo(lx[i]!, ly[i]!, (lx[i]! + lx[i + 1]!) / 2, (ly[i]! + ly[i + 1]!) / 2);
  }
  sink.lineTo(lx[last]!, ly[last]!);
  traceCap(sink, points[to * 3]!, points[to * 3 + 1]!, nx, ny, radii[to]!);
  for (let i = last - 1; i > 0; i--) {
    sink.quadTo(rx[i]!, ry[i]!, (rx[i]! + rx[i - 1]!) / 2, (ry[i]! + ry[i - 1]!) / 2);
  }
  sink.lineTo(rx[0]!, ry[0]!);
  traceCap(sink, points[from * 3]!, points[from * 3 + 1]!, -firstNx, -firstNy, radii[from]!);
  sink.close();
}

/** The outline of a stroke whose width follows stylus pressure. Fill it with the non-zero rule. */
export function traceOutline(points: number[], width: number, sink: PathSink): void {
  'worklet';
  const n = Math.floor(points.length / 3);
  if (!n) return;
  const radii: number[] = [];
  let p = points[2]!;
  for (let i = 0; i < n; i++) {
    p += (points[i * 3 + 2]! - p) * 0.45;
    radii.push(radiusFor(width, p));
  }
  let from = 0;
  for (let i = 1; i < n - 1; i++) {
    const ax = points[i * 3]! - points[(i - 1) * 3]!;
    const ay = points[i * 3 + 1]! - points[(i - 1) * 3 + 1]!;
    const bx = points[(i + 1) * 3]! - points[i * 3]!;
    const by = points[(i + 1) * 3 + 1]! - points[i * 3 + 1]!;
    // A sharp turn would fold the outline over itself. Two rounded runs that meet look right.
    if (ax * bx + ay * by < 0) {
      traceRun(points, radii, from, i, sink);
      from = i;
    }
  }
  traceRun(points, radii, from, n - 1, sink);
}

class StringSink implements PathSink {
  d = '';
  constructor(
    private x: number,
    private y: number,
  ) {}
  private add(command: string, ...n: number[]): void {
    this.d += command + n.map((v, i) => Math.round((v + (i % 2 ? this.y : this.x)) * 100) / 100).join(' ');
  }
  moveTo(x: number, y: number): void {
    this.add('M', x, y);
  }
  lineTo(x: number, y: number): void {
    this.add('L', x, y);
  }
  quadTo(cx: number, cy: number, x: number, y: number): void {
    this.add('Q', cx, cy, x, y);
  }
  cubicTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): void {
    this.add('C', ax, ay, bx, by, x, y);
  }
  close(): void {
    this.d += 'Z';
  }
}

/** The points can be relative to a place on the page. */
export function linePath(points: number[], x = 0, y = 0): string {
  const sink = new StringSink(x, y);
  traceLine(points, 2, sink);
  return sink.d;
}

export function outlinePath(points: number[], width: number, x = 0, y = 0): string {
  const sink = new StringSink(x, y);
  traceOutline(points, width, sink);
  return sink.d;
}

/**
 * Adds a sample to a stroke that is being drawn. Jitter is smoothed, and samples that hardly
 * moved are left out, which keeps strokes small without changing how they look.
 * Returns false when nothing changed.
 */
export function extendStroke(points: number[], stride: number, x: number, y: number, pressure: number, least: number): boolean {
  'worklet';
  const n = points.length;
  if (!n) {
    points.push(x, y);
    if (stride === 3) points.push(pressure);
    return true;
  }
  const px = points[n - stride]!;
  const py = points[n - stride + 1]!;
  const dx = x - px;
  const dy = y - py;
  if (dx * dx + dy * dy < least * least) {
    // Pressing harder without moving still makes a thicker dot.
    if (stride !== 3 || pressure <= points[n - 1]!) return false;
    points[n - 1] = pressure;
    return true;
  }
  points.push(px + dx * 0.65, py + dy * 0.65);
  if (stride === 3) points.push(pressure);
  return true;
}

export interface FinishedStroke {
  x: number;
  y: number;
  w: number;
  h: number;
  points: number[];
}

/** Moves a list of page points to a tight box and rounds them, ready to store. */
export function packStroke(points: number[], stride: number): FinishedStroke {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + stride <= points.length; i += stride) {
    x0 = Math.min(x0, points[i]!);
    y0 = Math.min(y0, points[i + 1]!);
    x1 = Math.max(x1, points[i]!);
    y1 = Math.max(y1, points[i + 1]!);
  }
  const x = round1(x0);
  const y = round1(y0);
  const out: number[] = [];
  for (let i = 0; i + stride <= points.length; i += stride) {
    out.push(round1(points[i]! - x), round1(points[i + 1]! - y));
    if (stride === 3) out.push(Math.round(clamp(points[i + 2]!, 0, 1) * 100) / 100);
  }
  return { x, y, w: round1(x1 - x), h: round1(y1 - y), points: out };
}
