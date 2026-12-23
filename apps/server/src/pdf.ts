import fs from 'node:fs/promises';
import { lineHeight, measure, PAGE_H, PAGE_W, parsePath, type PageElement, type Prim } from '@frog/core';
import fontkit from '@pdf-lib/fontkit';
import {
  appendBezierCurve,
  beginText,
  closePath,
  concatTransformationMatrix,
  drawObject,
  endText,
  fill,
  fillAndStroke,
  lineTo,
  moveTo,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSpacing,
  setDashPattern,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  setTextMatrix,
  showText,
  stroke,
  type PDFFont,
  type PDFImage,
  type PDFOperator,
  type PDFPage,
} from 'pdf-lib';
import { fontFiles, fontFor, glyphs, hasGlyphs, type FontFile } from './fonts';
import { hasEmoji, loadPictures, toPng, type LoadPicture, type Picture } from './render';

/** US Letter, which has the same proportions as a notebook page. */
const SHEET = { w: 612, h: 792 };
const K = SHEET.w / PAGE_W;

export interface PdfPage {
  prims: Prim[];
  /** Elements are only needed for their web links. */
  elements: PageElement[];
}

function rgb(hex: string): [number, number, number] {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  return [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) || 0) / 255) as [number, number, number];
}

/** Shapes, ink and words stay vectors, so an exported page prints sharply and its text can be searched. */
class PdfWriter {
  private fonts = new Map<FontFile, PDFFont>();
  private images = new Map<string, PDFImage>();
  private keys = new Map<string, PDFName>();
  private out: PDFOperator[] = [];
  private page!: PDFPage;

  constructor(
    private doc: PDFDocument,
    private load: LoadPicture,
    private fontsDir?: string,
  ) {}

  private async font(file: FontFile): Promise<PDFFont> {
    let f = this.fonts.get(file);
    if (!f) {
      // Whole fonts are embedded, because fontkit's subsetting loses letters of our handwriting font.
      f = await this.doc.embedFont(await fs.readFile(fontFiles[file]), { subset: false });
      this.fonts.set(file, f);
    }
    return f;
  }

  private async image(id: string, picture: Picture): Promise<PDFImage> {
    let image = this.images.get(id);
    if (!image) {
      if (picture.mime === 'image/jpeg') image = await this.doc.embedJpg(picture.data);
      else if (picture.mime === 'image/png') image = await this.doc.embedPng(picture.data);
      else {
        // PDF has no GIF, so a GIF is turned into a PNG first.
        const png = await toPng([{ t: 'image', x: 0, y: 0, w: 1600, h: 1600, src: id }], { width: 1600, height: 1600, scale: 1 }, { load: async () => picture });
        image = await this.doc.embedPng(png);
      }
      this.images.set(id, image);
    }
    return image;
  }

  /** Resources are named once per page. */
  private key(name: string, make: () => PDFName): PDFName {
    let k = this.keys.get(name);
    if (!k) {
      k = make();
      this.keys.set(name, k);
    }
    return k;
  }

  private style(p: { fill?: string; stroke?: string; sw?: number; dash?: number[]; butt?: boolean }): PDFOperator | null {
    const lined = Boolean(p.stroke && p.sw);
    if (p.fill) this.out.push(setFillingRgbColor(...rgb(p.fill)));
    if (lined) {
      this.out.push(setStrokingRgbColor(...rgb(p.stroke!)), setLineWidth(p.sw!), setLineCap(p.butt ? 0 : 1), setLineJoin(1), setDashPattern(p.dash ?? [], 0));
    }
    return p.fill && lined ? fillAndStroke() : p.fill ? fill() : lined ? stroke() : null;
  }

  private trace(d: string): void {
    let x = 0;
    let y = 0;
    for (const s of parsePath(d)) {
      switch (s[0]) {
        case 'M':
          this.out.push(moveTo(s[1], s[2]));
          [x, y] = [s[1], s[2]];
          break;
        case 'L':
          this.out.push(lineTo(s[1], s[2]));
          [x, y] = [s[1], s[2]];
          break;
        case 'Q': {
          const [, cx, cy, ex, ey] = s;
          this.out.push(appendBezierCurve(x + ((cx - x) * 2) / 3, y + ((cy - y) * 2) / 3, ex + ((cx - ex) * 2) / 3, ey + ((cy - ey) * 2) / 3, ex, ey));
          [x, y] = [ex, ey];
          break;
        }
        case 'C':
          this.out.push(appendBezierCurve(s[1], s[2], s[3], s[4], s[5], s[6]));
          [x, y] = [s[5], s[6]];
          break;
        case 'Z':
          this.out.push(closePath());
          break;
      }
    }
  }

  private async text(p: Extract<Prim, { t: 'text' }>): Promise<void> {
    if (!p.text.trim()) return;
    const width = measure(p.text, p.font, p.size, p.weight) + (p.spacing ?? 0) * [...p.text].length;
    const x = p.anchor === 'middle' ? p.x - width / 2 : p.anchor === 'end' ? p.x - width : p.x;
    const own = fontFor(p.font, p.weight);
    const fallback: FontFile = p.weight === 700 ? 'fallback700' : 'fallback400';
    const file = hasEmoji(p.text) ? null : hasGlyphs(own, p.text) ? own : hasGlyphs(fallback, p.text) ? fallback : null;
    if (!file) return this.pictureOfText(p, x, width);
    const font = await this.font(file);
    const key = this.key(`font:${file}`, () => this.page.node.newFontDictionary(font.name, font.ref));
    const { ids, width: natural } = glyphs(file, p.text, p.size);
    const squeeze = p.w && natural ? p.w / natural : 1;
    this.out.push(
      beginText(),
      setFillingRgbColor(...rgb(p.fill)),
      setFontAndSize(key, p.size),
      setCharacterSpacing(p.spacing ?? 0),
      setTextMatrix(squeeze, 0, 0, -1, x, p.y),
      showText(PDFHexString.of(ids.map((id) => id.toString(16).padStart(4, '0')).join(''))),
      endText(),
    );
  }

  /** Emoji and scripts without an embedded font are drawn by the picture renderer, which can use system fonts. */
  private async pictureOfText(p: Extract<Prim, { t: 'text' }>, x: number, width: number): Promise<void> {
    const h = lineHeight(p.font, p.size) * 1.3;
    const w = width + p.size;
    const png = await toPng([{ ...p, x: 0, y: p.size * 1.1, anchor: 'start' }], { width: w, height: h, scale: 3 }, { fontsDir: this.fontsDir });
    this.drawImage(await this.doc.embedPng(png), `text:${this.keys.size}`, x, p.y - p.size * 1.1, w, h);
  }

  private drawImage(image: PDFImage, name: string, x: number, y: number, w: number, h: number): void {
    const key = this.key(name, () => this.page.node.newXObject('Image', image.ref));
    this.out.push(pushGraphicsState(), concatTransformationMatrix(w, 0, 0, -h, x, y + h), drawObject(key), popGraphicsState());
  }

  private async prims(list: Prim[], pictures: Map<string, Picture>): Promise<void> {
    for (const p of list) {
      switch (p.t) {
        case 'rect': {
          if (p.shadow) await this.prims([{ ...p, y: p.y + 5, shadow: false, fill: '#e8ebea', stroke: undefined }], pictures);
          const r = Math.min(p.r ?? 0, p.w / 2, p.h / 2);
          const paint = this.style(p);
          if (!paint) break;
          const [x, y, right, bottom] = [p.x, p.y, p.x + p.w, p.y + p.h];
          this.trace(
            r
              ? `M${x + r} ${y}H${right - r}A${r} ${r} 0 0 1 ${right} ${y + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}H${x + r}A${r} ${r} 0 0 1 ${x} ${bottom - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
              : `M${x} ${y}H${right}V${bottom}H${x}Z`,
          );
          this.out.push(paint);
          break;
        }
        case 'ellipse': {
          const paint = this.style(p);
          if (!paint) break;
          this.trace(`M${p.cx - p.rx} ${p.cy}A${p.rx} ${p.ry} 0 1 1 ${p.cx + p.rx} ${p.cy}A${p.rx} ${p.ry} 0 1 1 ${p.cx - p.rx} ${p.cy}Z`);
          this.out.push(paint);
          break;
        }
        case 'path': {
          this.out.push(pushGraphicsState());
          if (p.multiply) {
            const key = this.key('multiply', () => this.page.node.newExtGState('GS', this.doc.context.obj({ Type: 'ExtGState', BM: 'Multiply' })));
            this.out.push(setGraphicsState(key));
          }
          const paint = this.style(p);
          if (paint) {
            this.trace(p.d);
            this.out.push(paint);
          }
          this.out.push(popGraphicsState());
          break;
        }
        case 'text':
          await this.text(p);
          break;
        case 'image': {
          const picture = pictures.get(p.src);
          if (picture) this.drawImage(await this.image(p.src, picture), `image:${p.src}`, p.x, p.y, p.w, p.h);
          break;
        }
        case 'group': {
          this.out.push(pushGraphicsState());
          if (p.tx || p.ty) this.out.push(concatTransformationMatrix(1, 0, 0, 1, p.tx ?? 0, p.ty ?? 0));
          if (p.rot) {
            const a = (p.rot * Math.PI) / 180;
            const [cx, cy, c, s] = [p.cx ?? 0, p.cy ?? 0, Math.cos(a), Math.sin(a)];
            this.out.push(concatTransformationMatrix(c, s, -s, c, cx - cx * c + cy * s, cy - cx * s - cy * c));
          }
          if (p.sx !== undefined || p.sy !== undefined) this.out.push(concatTransformationMatrix(p.sx ?? 1, 0, 0, p.sy ?? p.sx ?? 1, 0, 0));
          await this.prims(p.children, pictures);
          this.out.push(popGraphicsState());
          break;
        }
      }
    }
  }

  async add({ prims, elements }: PdfPage): Promise<void> {
    this.page = this.doc.addPage([SHEET.w, SHEET.h]);
    this.keys = new Map();
    // From here on, positions are page units measured from the top, exactly as on screen.
    this.out = [pushGraphicsState(), concatTransformationMatrix(K, 0, 0, -K, 0, SHEET.h)];
    await this.prims(prims, await loadPictures(prims, this.load));
    this.out.push(popGraphicsState());
    this.page.pushOperators(...this.out);
    for (const el of elements) {
      if (el.type !== 'text' || !el.link) continue;
      const link = this.doc.context.register(
        this.doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [el.x * K, SHEET.h - (el.y + el.h) * K, (el.x + el.w) * K, SHEET.h - el.y * K],
          Border: [0, 0, 0],
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(el.link) },
        }),
      );
      this.page.node.addAnnot(link);
    }
  }
}

export async function toPdf(title: string, pages: PdfPage[], load: LoadPicture, fontsDir?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title);
  doc.setCreator('My Daily Frog');
  doc.setProducer('My Daily Frog');
  const writer = new PdfWriter(doc, load, fontsDir);
  for (const page of pages) await writer.add(page);
  return doc.save();
}

/** Page height in points, for tests. */
export const PDF_SCALE = SHEET.h / PAGE_H;
