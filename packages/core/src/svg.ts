import type { Prim } from './prims';
import type { FontName } from './types';

/** DM Sans is second because it has the arrows that Caveat lacks. */
export const FONT_STACK: Record<FontName, string> = {
  hand: "Caveat, 'DM Sans', 'DejaVu Sans', sans-serif",
  sans: "'DM Sans', 'DejaVu Sans', sans-serif",
  serif: "Fraunces, 'DejaVu Sans', serif",
};

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeXml(s: string): string {
  // Control characters are not allowed in XML at all, so they are dropped.
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"']/g, (c) => ENTITIES[c]!);
}

const n = (v: number): string => String(Math.round(v * 100) / 100);

function paint(p: { fill?: string; stroke?: string; sw?: number; dash?: number[]; butt?: boolean }): string {
  let out = ` fill="${p.fill ? escapeXml(p.fill) : 'none'}"`;
  if (p.stroke && p.sw) {
    out += ` stroke="${escapeXml(p.stroke)}" stroke-width="${n(p.sw)}" stroke-linecap="${p.butt ? 'butt' : 'round'}" stroke-linejoin="round"`;
    if (p.dash) out += ` stroke-dasharray="${p.dash.map(n).join(' ')}"`;
  }
  return out;
}

export function groupTransform(p: Extract<Prim, { t: 'group' }>): string {
  const parts: string[] = [];
  if (p.tx || p.ty) parts.push(`translate(${n(p.tx ?? 0)} ${n(p.ty ?? 0)})`);
  if (p.rot) parts.push(`rotate(${n(p.rot)} ${n(p.cx ?? 0)} ${n(p.cy ?? 0)})`);
  if (p.sx !== undefined || p.sy !== undefined) parts.push(`scale(${p.sx ?? 1} ${p.sy ?? p.sx ?? 1})`);
  return parts.join(' ');
}

export interface SvgOptions {
  /** Turns a file id into something an <image> can load. Return null to leave it out. */
  image?: (src: string) => string | null;
}

export function primsToSvg(prims: Prim[], options: SvgOptions = {}): string {
  let out = '';
  for (const p of prims) {
    switch (p.t) {
      case 'rect':
        if (p.shadow) {
          out += `<rect x="${n(p.x)}" y="${n(p.y + 5)}" width="${n(p.w)}" height="${n(p.h)}" rx="${n(p.r ?? 0)}" fill="#193a30" fill-opacity="0.1"/>`;
        }
        out += `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}"${p.r ? ` rx="${n(p.r)}"` : ''}${paint(p)}/>`;
        break;
      case 'ellipse':
        out += `<ellipse cx="${n(p.cx)}" cy="${n(p.cy)}" rx="${n(p.rx)}" ry="${n(p.ry)}"${paint(p)}/>`;
        break;
      case 'path':
        out += `<path d="${escapeXml(p.d)}"${paint(p)}${p.multiply ? ' style="mix-blend-mode:multiply"' : ''}/>`;
        break;
      case 'text':
        out +=
          `<text x="${n(p.x)}" y="${n(p.y)}" font-family="${escapeXml(FONT_STACK[p.font])}" font-size="${n(p.size)}" font-weight="${p.weight}" fill="${escapeXml(p.fill)}"` +
          (p.anchor && p.anchor !== 'start' ? ` text-anchor="${p.anchor}"` : '') +
          (p.spacing ? ` letter-spacing="${n(p.spacing)}"` : '') +
          (p.w ? ` textLength="${n(p.w)}" lengthAdjust="spacingAndGlyphs"` : '') +
          ` xml:space="preserve">${escapeXml(p.text)}</text>`;
        break;
      case 'image': {
        const href = options.image ? options.image(p.src) : p.src;
        if (href) {
          out += `<image x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" preserveAspectRatio="none" href="${escapeXml(href)}"/>`;
        }
        break;
      }
      case 'group': {
        const t = groupTransform(p);
        out += `<g${t ? ` transform="${t}"` : ''}>${primsToSvg(p.children, options)}</g>`;
        break;
      }
    }
  }
  return out;
}

export function svgDocument(prims: Prim[], width: number, height: number, options: SvgOptions & { scale?: number } = {}): string {
  const scale = options.scale ?? 1;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width * scale)}" height="${n(height * scale)}" viewBox="0 0 ${n(width)} ${n(height)}">` +
    `${primsToSvg(prims, options)}</svg>`
  );
}
