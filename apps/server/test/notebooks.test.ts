import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { newId, type Changes, type NotebookSummary } from '@frog/core';
import { WebSocket } from 'ws';
import { boot, newNotebook, page, PNG, put, words, type Body, type Harness } from './helpers';

let h: Harness;
let ana: string;
before(async () => {
  h = await boot();
  ana = await h.signIn('ana@example.com');
});
after(() => h.close());

const pull = async (id: string, since = 0, token = ana): Promise<Changes> => (await h.call('GET', `/api/notebooks/${id}/changes?since=${since}`, { token })).body;
/** Pass null as the token to call without an account. */
const push = (id: string, ops: unknown[], since = 0, token: string | null = ana, link?: string) =>
  h.call('POST', `/api/notebooks/${id}/sync`, { token: token ?? undefined, link, json: { ops, since } });

describe('sync', () => {
  it('creates a notebook once, however often the request is repeated', async () => {
    const p = page();
    const json = { id: newId(), title: 'Twice', cover: { art: 'rays', turn: 0 }, content: [{ page: p, elements: [] }] };
    assert.equal((await h.call('POST', '/api/notebooks', { token: ana, json })).status, 201);
    assert.equal((await h.call('POST', '/api/notebooks', { token: ana, json })).status, 201);
    const { notebooks } = (await h.call('GET', '/api/notebooks', { token: ana })).body as { notebooks: NotebookSummary[] };
    assert.equal(notebooks.filter((n) => n.title === 'Twice').length, 1);
  });

  it('sends only what changed since the last visit', async () => {
    const nb = await newNotebook(h, ana);
    const first = await pull(nb.id);
    assert.equal(first.full, true);
    const el = words(nb.page.id, 'Tadpoles');
    const { body } = await push(nb.id, [put(el)], first.rev);
    assert.deepEqual((body as Changes).elements.map((e) => e.id), [el.id]);
    assert.equal(body.full, false);
    const gone = await push(nb.id, [{ op: 'element.delete', id: el.id, pageId: nb.page.id, at: Date.now() }], body.rev);
    assert.deepEqual(gone.body.deletedElements, [el.id]);
    assert.equal((await pull(nb.id)).elements.length, 1);
  });

  it('keeps the newest edit, whatever order devices come back in', async () => {
    const nb = await newNotebook(h, ana);
    const el = words(nb.page.id, 'new', { updatedAt: Date.now() - 1000 });
    await push(nb.id, [put(el)]);
    await push(nb.id, [put({ ...el, text: 'old', updatedAt: el.updatedAt - 5000 })]);
    const find = async () => (await pull(nb.id)).elements.find((e) => e.id === el.id) as typeof el | undefined;
    assert.equal((await find())!.text, 'new');
    // An old delete does not remove a newer edit either.
    await push(nb.id, [{ op: 'element.delete', id: el.id, pageId: nb.page.id, at: el.updatedAt - 1 }]);
    assert.ok(await find());
  });

  it('does not let a device with a fast clock win forever', async () => {
    const nb = await newNotebook(h, ana);
    const el = words(nb.page.id, 'from the future', { updatedAt: Date.now() + 86_400_000 });
    await push(nb.id, [put(el)]);
    await new Promise((r) => setTimeout(r, 5));
    await push(nb.id, [put({ ...el, text: 'now', updatedAt: Date.now() })]);
    assert.equal(((await pull(nb.id)).elements.find((e) => e.id === el.id) as typeof el).text, 'now');
  });

  it('brings a deleted page back with everything on it', async () => {
    const nb = await newNotebook(h, ana);
    const extra = page({ title: 'Second', order: 2 });
    const el = words(extra.id, 'still here');
    const before = (await push(nb.id, [{ op: 'page', page: extra }, put(el)])).body as Changes;
    const gone = (await push(nb.id, [{ op: 'page.delete', id: extra.id, at: Date.now() }], before.rev)).body as Changes;
    assert.deepEqual(gone.deletedPages, [extra.id]);
    assert.ok(!(await pull(nb.id)).elements.some((e) => e.id === el.id));
    const back = (await push(nb.id, [{ op: 'page', page: { ...extra, updatedAt: Date.now() + 5 } }], gone.rev)).body as Changes;
    assert.deepEqual(back.pages.map((p) => p.id), [extra.id]);
    assert.deepEqual(back.elements.map((e) => e.id), [el.id]);
  });

  it('refuses drawings that are not drawings', async () => {
    const nb = await newNotebook(h, ana);
    const bad = [
      { ...words(nb.page.id, 'x'), color: 'red;background:url(x)' },
      { ...words(nb.page.id, 'x'), link: 'javascript:alert(1)' },
      { ...words(nb.page.id, 'x'), size: 1e9 },
      { id: newId(), pageId: nb.page.id, type: 'path', d: 'M0 0"/><script>', vw: 10, vh: 10, width: 1, x: 0, y: 0, w: 10, h: 10, z: 1, updatedAt: 1 },
      { id: newId(), pageId: nb.page.id, type: 'image', src: '../../etc/passwd', x: 0, y: 0, w: 10, h: 10, z: 1, updatedAt: 1 },
      { ...words(nb.page.id, 'x'), type: 'iframe' },
    ];
    for (const element of bad) assert.equal((await push(nb.id, [{ op: 'element', element }])).status, 400, JSON.stringify(element).slice(0, 80));
    assert.equal((await pull(nb.id)).elements.length, 1);
  });

  it('finds words on pages, and treats % as a character', async () => {
    const nb = await newNotebook(h, ana, 'Searchable');
    await push(nb.id, [put(words(nb.page.id, 'Humidity was 80% at dawn'))]);
    const search = async (q: string) => (await h.call('GET', `/api/search?q=${encodeURIComponent(q)}`, { token: ana })).body.results as { notebookId: string; excerpt: string }[];
    assert.equal((await search('HUMIDITY'))[0]!.notebookId, nb.id);
    assert.match((await search('80%'))[0]!.excerpt, /80% at dawn/);
    assert.doesNotMatch((await search('humidity'))[0]!.excerpt, /Sticky note/);
    assert.equal((await search('8%a')).length, 0);
    const ben = await h.signIn('searcher@example.com');
    assert.equal((await h.call('GET', '/api/search?q=humidity', { token: ben })).body.results.length, 0);
  });
});

describe('the shelf', () => {
  it('moves through trash and back, and deletes for good only from the trash', async () => {
    const nb = await newNotebook(h, ana, 'Old');
    assert.equal((await h.call('DELETE', `/api/notebooks/${nb.id}`, { token: ana })).status, 409);
    await h.call('PUT', `/api/notebooks/${nb.id}/trash`, { token: ana, json: { on: true } });
    assert.equal((await push(nb.id, [put(words(nb.page.id, 'late'))])).status, 409);
    await h.call('PUT', `/api/notebooks/${nb.id}/trash`, { token: ana, json: { on: false } });
    assert.equal((await push(nb.id, [put(words(nb.page.id, 'fine'))])).status, 200);
    await h.call('PUT', `/api/notebooks/${nb.id}/trash`, { token: ana, json: { on: true } });
    assert.equal((await h.call('DELETE', `/api/notebooks/${nb.id}`, { token: ana })).status, 200);
    assert.equal((await h.call('GET', `/api/notebooks/${nb.id}`, { token: ana })).status, 404);
  });

  it('empties trash after 30 days', async () => {
    const nb = await newNotebook(h, ana, 'Forgotten');
    await h.call('PUT', `/api/notebooks/${nb.id}/trash`, { token: ana, json: { on: true } });
    assert.equal(h.services.store.emptyOldTrash(Date.now() + 29 * 86_400_000), 0);
    assert.equal(h.services.store.emptyOldTrash(Date.now() + 31 * 86_400_000), 1);
  });

  it('copies a notebook, and the copy keeps its pictures when the original goes', async () => {
    const nb = await newNotebook(h, ana, 'With picture');
    const file = newId();
    assert.equal((await h.call('PUT', `/api/notebooks/${nb.id}/files/${file}`, { token: ana, body: PNG, type: 'image/png' })).status, 201);
    await push(nb.id, [put({ id: newId(), pageId: nb.page.id, type: 'image', src: file, x: 0, y: 0, w: 10, h: 10, z: 1, updatedAt: Date.now() })]);
    const copy = (await h.call('POST', `/api/notebooks/${nb.id}/duplicate`, { token: ana })).body.notebook as NotebookSummary;
    assert.equal(copy.title, 'With picture copy');
    await h.call('PUT', `/api/notebooks/${nb.id}/trash`, { token: ana, json: { on: true } });
    await h.call('DELETE', `/api/notebooks/${nb.id}`, { token: ana });
    assert.equal((await h.call('GET', `/files/${file}`)).status, 200);
    await h.call('PUT', `/api/notebooks/${copy.id}/trash`, { token: ana, json: { on: true } });
    await h.call('DELETE', `/api/notebooks/${copy.id}`, { token: ana });
    assert.equal((await h.call('GET', `/files/${file}`)).status, 404);
  });
});

describe('sharing', () => {
  it('hides a notebook from strangers', async () => {
    const nb = await newNotebook(h, ana);
    const ben = await h.signIn('ben@example.com');
    for (const [method, path] of [['GET', ''], ['GET', '/changes'], ['GET', '/sharing'], ['GET', '/chat'], ['GET', '/voice'], ['GET', '/export?format=pdf'], ['POST', '/duplicate']] as const) {
      assert.equal((await h.call(method, `/api/notebooks/${nb.id}${path}`, { token: ben })).status, 404, path);
      assert.ok((await h.call(method, `/api/notebooks/${nb.id}${path}`)).status >= 400, path);
    }
    assert.equal((await push(nb.id, [], 0, ben)).status, 404);
  });

  it('gives viewers a read-only notebook and editors a writable one', async () => {
    const nb = await newNotebook(h, ana, 'Shared');
    const cat = await h.signIn('cat@example.com');
    const invite = (role: string) => h.call('PUT', `/api/notebooks/${nb.id}/people`, { token: ana, json: { email: 'Cat@example.com', role } });
    await invite('viewer');
    const shelf = (await h.call('GET', '/api/notebooks', { token: cat })).body.notebooks as NotebookSummary[];
    assert.equal(shelf.find((n) => n.id === nb.id)!.role, 'viewer');
    assert.equal((await push(nb.id, [put(words(nb.page.id, 'no'))], 0, cat)).status, 403);
    await invite('editor');
    assert.equal((await push(nb.id, [put(words(nb.page.id, 'yes'))], 0, cat)).status, 200);
    // Editors cannot invite, share or delete.
    assert.equal((await h.call('PUT', `/api/notebooks/${nb.id}/people`, { token: cat, json: { email: 'x@example.com', role: 'editor' } })).status, 403);
    assert.equal((await h.call('PUT', `/api/notebooks/${nb.id}/link`, { token: cat, json: { access: 'edit' } })).status, 403);
    assert.equal((await h.call('PUT', `/api/notebooks/${nb.id}/trash`, { token: cat, json: { on: true } })).status, 403);
    // They can leave.
    assert.equal((await h.call('DELETE', `/api/notebooks/${nb.id}/people/cat@example.com`, { token: cat })).status, 200);
    assert.equal((await pull(nb.id, 0, cat) as unknown as { error: { code: string } }).error.code, 'not_found');
  });

  it('opens a link for anyone, until it is turned off or replaced', async () => {
    const nb = await newNotebook(h, ana, 'Linked');
    const setLink = async (access: string, renew = false) => (await h.call('PUT', `/api/notebooks/${nb.id}/link`, { token: ana, json: { access, renew } })).body.link.token as string;
    const link = await setLink('view');
    assert.equal((await h.call('GET', `/api/links/${link}`)).body.notebook.role, 'viewer');
    assert.equal((await h.call('GET', `/api/notebooks/${nb.id}/changes`, { link })).body.elements.length, 1);
    assert.equal((await push(nb.id, [], 0, null, link)).status, 403);
    const seen = (await h.call('GET', `/api/notebooks/${nb.id}/sharing`, { link })).body;
    assert.equal(seen.owner.email, null);
    assert.equal(seen.link.token, null);

    assert.equal(await setLink('edit'), link);
    assert.equal((await push(nb.id, [put(words(nb.page.id, 'from a link'))], 0, null, link)).status, 200);
    const next = await setLink('edit', true);
    assert.notEqual(next, link);
    assert.equal((await h.call('GET', `/api/links/${link}`)).status, 404);
    await setLink('off');
    assert.equal((await h.call('GET', `/api/notebooks/${nb.id}/changes`, { link: next })).status, 404);
  });
});

describe('live updates', () => {
  const open = async (hello: object) => {
    const ws = new WebSocket(`${h.url.replace('http', 'ws')}/api/live`);
    const seen: { type: string; id?: string }[] = [];
    let wake = () => {};
    ws.on('message', (m) => {
      seen.push(JSON.parse(String(m)));
      wake();
    });
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'hello', ...hello }));
    const until = async (test: (e: { type: string; id?: string }) => boolean) => {
      const stop = Date.now() + 3000;
      while (!seen.some(test)) {
        if (Date.now() > stop) throw new Error(`Never came. Seen: ${JSON.stringify(seen)}`);
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, 200);
        });
      }
    };
    return { ws, seen, until };
  };

  it('tells other devices to pull, and says when access ends', async () => {
    const nb = await newNotebook(h, ana, 'Live');
    const dan = await h.signIn('dan@example.com');
    await h.call('PUT', `/api/notebooks/${nb.id}/people`, { token: ana, json: { email: 'dan@example.com', role: 'viewer' } });
    const live = await open({ token: dan });
    await live.until((e) => e.type === 'ready');
    live.ws.send(JSON.stringify({ type: 'watch', ids: [nb.id] }));
    await new Promise((r) => setTimeout(r, 50));
    await push(nb.id, [put(words(nb.page.id, 'hello'))]);
    await live.until((e) => e.type === 'notebook' && e.id === nb.id);
    await h.call('PUT', `/api/notebooks/${nb.id}/people`, { token: ana, json: { email: 'dan@example.com', role: 'editor' } });
    await live.until((e) => e.type === 'access' && e.id === nb.id);
    await h.call('DELETE', `/api/notebooks/${nb.id}/people/dan@example.com`, { token: ana });
    await live.until((e) => e.type === 'closed' && e.id === nb.id);
    const count = live.seen.length;
    await push(nb.id, [put(words(nb.page.id, 'secret'))]);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(live.seen.length, count);
    live.ws.close();
  });

  it('ignores a request to watch someone else’s notebook', async () => {
    const nb = await newNotebook(h, ana, 'Private');
    const eve = await open({ token: await h.signIn('eve@example.com') });
    await eve.until((e) => e.type === 'ready');
    eve.ws.send(JSON.stringify({ type: 'watch', ids: [nb.id] }));
    await new Promise((r) => setTimeout(r, 50));
    await push(nb.id, [put(words(nb.page.id, 'hi'))]);
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(!eve.seen.some((e) => e.type === 'notebook'));
    eve.ws.close();
  });
});

describe('files and exports', () => {
  it('checks what is inside a file and serves it safely', async () => {
    const nb = await newNotebook(h, ana);
    const upload = (body: Body, type: string) => h.call('PUT', `/api/notebooks/${nb.id}/files/${newId()}`, { token: ana, body, type });
    assert.equal((await upload('<svg onload="alert(1)"/>', 'image/svg+xml')).status, 415);
    assert.equal((await upload('<html>', 'image/png')).status, 415);
    const { body } = await upload(PNG, 'image/png');
    const got = await h.call('GET', `/files/${body.id}`);
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.match(got.headers.get('content-security-policy')!, /sandbox/);
    const part = await h.call('GET', `/files/${body.id}`, { headers: { Range: 'bytes=0-3' } });
    assert.equal(part.status, 206);
    assert.deepEqual([...part.body], [0x89, 0x50, 0x4e, 0x47]);
  });

  it('exports PDF, PNG and ZIP, also for someone who only has a view link', async () => {
    const nb = await newNotebook(h, ana, 'Pond: "north/south"');
    await push(nb.id, [{ op: 'page', page: page({ title: 'Two', order: 2, template: 'dots' }) }]);
    const link = (await h.call('PUT', `/api/notebooks/${nb.id}/link`, { token: ana, json: { access: 'view' } })).body.link.token;
    const start = async (query: string) => {
      const res = await h.call('GET', `/api/notebooks/${nb.id}/export?${query}`, { link });
      return { head: String.fromCharCode(...(res.body as Uint8Array).slice(0, 4)), name: res.headers.get('content-disposition') };
    };
    const pdf = await start('format=pdf');
    assert.equal(pdf.head, '%PDF');
    assert.match(pdf.name!, /filename="Pond north south\.pdf"/);
    assert.equal((await start(`format=png&pages=${nb.page.id}&paper=0`)).head.slice(1), 'PNG');
    assert.equal((await start('format=zip')).head.slice(0, 2), 'PK');
    assert.equal((await h.call('GET', `/api/notebooks/${nb.id}/export?format=pdf&pages=nope`, { link })).status, 404);
  });
});
