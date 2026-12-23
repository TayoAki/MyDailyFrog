import type { Box } from './geometry';

/** Absolute path segments. Arcs are turned into curves while parsing. */
export type Segment =
  | ['M', number, number]
  | ['L', number, number]
  | ['Q', number, number, number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z'];

const COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function tokenize(d: string): (string | number)[] {
  const out: (string | number)[] = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  let command = '';
  let index = 0;
  let last = 0;
  for (let m = re.exec(d); m; m = re.exec(d)) {
    if (/[^\s,]/.test(d.slice(last, m.index))) break;
    last = re.lastIndex;
    if (m[1]) {
      command = m[1].toUpperCase();
      index = 0;
      out.push(m[1]);
      continue;
    }
    // Arc flags may be written without separators, as in "a5 5 0 1110 0".
    if (command === 'A' && (index % 7 === 3 || index % 7 === 4)) {
      const flag = m[2]![0];
      if (flag === '0' || flag === '1') {
        out.push(Number(flag));
        re.lastIndex = m.index + 1;
        last = re.lastIndex;
        index++;
        continue;
      }
    }
    out.push(Number(m[2]));
    index++;
  }
  return out;
}

function arcToCurves(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  angle: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): Segment[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [['L', x2, y2]];
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  const over = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (over > 1) {
    rx *= Math.sqrt(over);
    ry *= Math.sqrt(over);
  }
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den)) * (large === sweep ? -1 : 1);
  const cxp = (k * rx * yp) / ry;
  const cyp = (-k * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const start = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let delta = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - start;
  if (sweep && delta < 0) delta += Math.PI * 2;
  if (!sweep && delta > 0) delta -= Math.PI * 2;
  const n = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
  const step = delta / n;
  const t = (4 / 3) * Math.tan(step / 4);
  const at = (a: number): [number, number] => [
    cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin,
    cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos,
  ];
  const slope = (a: number): [number, number] => [
    -rx * Math.sin(a) * cos - ry * Math.cos(a) * sin,
    -rx * Math.sin(a) * sin + ry * Math.cos(a) * cos,
  ];
  const out: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const a = start + step * i;
    const b = a + step;
    const [ax, ay] = at(a);
    const [bx, by] = at(b);
    const [sax, say] = slope(a);
    const [sbx, sby] = slope(b);
    out.push(['C', ax + t * sax, ay + t * say, bx - t * sbx, by - t * sby, bx, by]);
  }
  return out;
}

/** Reads SVG path data. Anything after the first mistake is ignored, as browsers do. */
export function parsePath(d: string): Segment[] {
  const tokens = tokenize(d);
  const out: Segment[] = [];
  let i = 0;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let controlX = 0;
  let controlY = 0;
  let previous = '';
  let command = '';
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (typeof token === 'string') {
      command = token;
      i++;
    } else if (!command || command === 'Z' || command === 'z') {
      break;
    }
    if (!out.length && command.toUpperCase() !== 'M') break;
    const kind = command.toUpperCase();
    const rel = command !== kind;
    const count = COUNTS[kind]!;
    const args = tokens.slice(i, i + count);
    if (args.length < count || args.some((a) => typeof a !== 'number' || !Number.isFinite(a))) break;
    i += count;
    const n = args as number[];
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (kind) {
      case 'M':
        x = ox + n[0]!;
        y = oy + n[1]!;
        startX = x;
        startY = y;
        out.push(['M', x, y]);
        command = rel ? 'l' : 'L';
        break;
      case 'L':
        x = ox + n[0]!;
        y = oy + n[1]!;
        out.push(['L', x, y]);
        break;
      case 'H':
        x = ox + n[0]!;
        out.push(['L', x, y]);
        break;
      case 'V':
        y = oy + n[0]!;
        out.push(['L', x, y]);
        break;
      case 'C':
        controlX = ox + n[2]!;
        controlY = oy + n[3]!;
        out.push(['C', ox + n[0]!, oy + n[1]!, controlX, controlY, ox + n[4]!, oy + n[5]!]);
        x = ox + n[4]!;
        y = oy + n[5]!;
        break;
      case 'S': {
        const smooth = previous === 'C' || previous === 'S';
        const ax = smooth ? 2 * x - controlX : x;
        const ay = smooth ? 2 * y - controlY : y;
        controlX = ox + n[0]!;
        controlY = oy + n[1]!;
        out.push(['C', ax, ay, controlX, controlY, ox + n[2]!, oy + n[3]!]);
        x = ox + n[2]!;
        y = oy + n[3]!;
        break;
      }
      case 'Q':
        controlX = ox + n[0]!;
        controlY = oy + n[1]!;
        x = ox + n[2]!;
        y = oy + n[3]!;
        out.push(['Q', controlX, controlY, x, y]);
        break;
      case 'T': {
        const smooth = previous === 'Q' || previous === 'T';
        controlX = smooth ? 2 * x - controlX : x;
        controlY = smooth ? 2 * y - controlY : y;
        x = ox + n[0]!;
        y = oy + n[1]!;
        out.push(['Q', controlX, controlY, x, y]);
        break;
      }
      case 'A': {
        const ex = ox + n[5]!;
        const ey = oy + n[6]!;
        out.push(...arcToCurves(x, y, n[0]!, n[1]!, n[2]!, n[3] !== 0, n[4] !== 0, ex, ey));
        x = ex;
        y = ey;
        break;
      }
      case 'Z':
        out.push(['Z']);
        x = startX;
        y = startY;
        break;
    }
    previous = kind;
  }
  return out;
}

const num = (n: number): string => String(Math.round(n * 100) / 100);

export function formatPath(segments: Segment[]): string {
  let out = '';
  for (const s of segments) {
    out += s[0];
    for (let i = 1; i < s.length; i++) out += (i > 1 ? ' ' : '') + num(s[i] as number);
  }
  return out;
}

export function transformPath(segments: Segment[], sx: number, sy: number, tx: number, ty: number): Segment[] {
  return segments.map((s) => {
    const next = [s[0]] as (string | number)[];
    for (let i = 1; i < s.length; i += 2) next.push((s[i] as number) * sx + tx, (s[i + 1] as number) * sy + ty);
    return next as unknown as Segment;
  });
}

/** Points along the path, one list per sub-path. Good for hit tests and bounds. */
export function flattenPath(segments: Segment[], steps = 12): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  let line: { x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  for (const s of segments) {
    if (s[0] === 'M') {
      line = [{ x: s[1], y: s[2] }];
      out.push(line);
      x = s[1];
      y = s[2];
    } else if (s[0] === 'L') {
      x = s[1];
      y = s[2];
      line.push({ x, y });
    } else if (s[0] === 'Q') {
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        line.push({
          x: u * u * x + 2 * u * t * s[1] + t * t * s[3],
          y: u * u * y + 2 * u * t * s[2] + t * t * s[4],
        });
      }
      x = s[3];
      y = s[4];
    } else if (s[0] === 'C') {
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        line.push({
          x: u * u * u * x + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t * t * t * s[5],
          y: u * u * u * y + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t * t * t * s[6],
        });
      }
      x = s[5];
      y = s[6];
    } else if (line.length) {
      const first = line[0]!;
      line.push({ ...first });
      x = first.x;
      y = first.y;
      line = [{ x, y }];
      out.push(line);
    }
  }
  return out.filter((l) => l.length > 1);
}

export function pathBounds(segments: Segment[]): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const line of flattenPath(segments)) {
    for (const p of line) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
