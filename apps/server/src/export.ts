import { byOrder, pageName, pagePrims, type Page } from '@frog/core';
import { zipSync } from 'fflate';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv, Services } from './context';
import { notFound, Refusal } from './http';
import { toPdf } from './pdf';
import { pageSize, readPicture, toPng } from './render';

export const fileName = (s: string): string =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Notebook';

async function eachOf<T, R>(items: T[], atOnce: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]!, i);
      }
    }),
  );
  return out;
}

export function exportRoutes(s: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get('/notebooks/:id/export', async (c) => {
    const nid = c.req.param('id');
    const n = s.store.need(nid, c.get('caller'), 'viewer');
    s.limiter.check(`export:${c.get('caller').user?.id ?? c.get('ip')}`, 20, 60_000, 'That is a lot of exports. Wait a minute, then try again.');
    const query = z
      .object({ format: z.enum(['pdf', 'png', 'zip']), pages: z.string().max(8000).default('all'), paper: z.enum(['0', '1']).default('1') })
      .safeParse(c.req.query());
    if (!query.success) throw new Refusal(400, 'Choose PDF, PNG or ZIP.', 'bad_request');
    const { format, pages: which, paper } = query.data;
    const all = s.store.pages(nid).sort(byOrder);
    const wanted = which === 'all' ? null : new Set(which.split(','));
    const pages = all.filter((p) => !wanted || wanted.has(p.id));
    if (!pages.length) throw notFound('That page');

    const load = async (id: string) => {
      const f = s.store.file(id);
      return f ? readPicture(s.store.filePath(id), f.mime) : null;
    };
    const png = (p: Page) => toPng(pagePrims(p.template, s.store.elements(nid, p.id), paper === '1'), pageSize(2), { load, fontsDir: s.env.fontsDir });
    const numbered = (p: Page) => `${String(all.indexOf(p) + 1).padStart(2, '0')} ${fileName(pageName(p, all.indexOf(p)))}`;

    let data: Uint8Array;
    let name: string;
    let mime: string;
    if (format === 'pdf') {
      const content = pages.map((p) => {
        const elements = s.store.elements(nid, p.id);
        return { prims: pagePrims(p.template, elements, paper === '1'), elements };
      });
      data = await toPdf(n.title, content, load, s.env.fontsDir);
      name = `${fileName(n.title)}.pdf`;
      mime = 'application/pdf';
    } else if (format === 'png') {
      data = await png(pages[0]!);
      name = `${fileName(n.title)} - ${numbered(pages[0]!)}.png`;
      mime = 'image/png';
    } else {
      const images = await eachOf(pages, 4, png);
      // PNG is already compressed, so the archive only bundles the files.
      data = zipSync(Object.fromEntries(pages.map((p, i) => [`${numbered(p)}.png`, new Uint8Array(images[i]!)])), { level: 0 });
      name = `${fileName(n.title)}.zip`;
      mime = 'application/zip';
    }
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': mime,
      'Content-Length': String(data.byteLength),
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()]/g, escape)}`,
    });
  });
  return app;
}
