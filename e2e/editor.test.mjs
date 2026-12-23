import assert from 'node:assert/strict';
import { notebook, PHONE, scenario, TABLET, until, words } from './helpers.mjs';

const kinds = (book) => book.elements.sort((a, b) => a.z - b.z).map((e) => e.type);

scenario('drawing, writing, sticky notes and shapes are saved', async (join) => {
  const maya = await join('maya');
  await maya.signIn();
  const { id } = await notebook(await maya.token(), 'Tools');
  await maya.visit(id);
  const { page } = maya;

  await page.keyboard.press('p');
  await maya.drag([240, 200], [320, 260], [400, 200], [480, 260]);
  await page.getByRole('radio', { name: 'Orange' }).click();
  await maya.drag([240, 320], [320, 380], [400, 320]);
  await page.keyboard.press('h');
  await maya.drag([240, 230], [480, 230]);
  await page.keyboard.press('t');
  await page.mouse.click(...(await maya.at([600, 200])));
  await page.keyboard.type('Water rises');
  await page.keyboard.press('Enter');
  await page.keyboard.type('through the xylem');
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.mouse.click(...(await maya.at([800, 440])));
  await page.keyboard.type('Ask about the roots');
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');
  await maya.drag([260, 480], [460, 620]);

  const book = await maya.stored(id, (b) => b.elements.length === 6);
  assert.deepEqual(kinds(book), ['stroke', 'stroke', 'stroke', 'text', 'sticky', 'shape']);
  const [pen, orange, marker, text, sticky] = book.elements;
  assert.notEqual(pen.color, orange.color);
  assert.equal(marker.tool, 'highlighter');
  assert.equal(text.text, 'Water rises\nthrough the xylem');
  assert.equal(sticky.text, 'Ask about the roots');
  assert.ok(Math.abs(pen.x - 240) < 3 && Math.abs(pen.w - 240) < 4, 'the line is where it was drawn');

  // Undo goes back one step at a time, and redo forward again.
  await page.keyboard.press('Control+z');
  await maya.stored(id, (b) => b.elements.length === 5);
  await page.keyboard.press('Control+y');
  await maya.stored(id, (b) => b.elements.length === 6);
  await page.reload();
  await page.getByText('through the xylem').first().waitFor();
  assert.equal(await page.locator('[data-testid=paper] svg > g').count(), 6);
});

scenario('things are moved, grouped, copied to another page and erased', async (join) => {
  const noor = await join('noor', { permissions: ['clipboard-read', 'clipboard-write'] });
  await noor.signIn();
  const { id, pages } = await notebook(await noor.token(), 'Arranging', [
    { title: 'One', elements: [words('Stem'), { type: 'shape', shape: 'ellipse', x: 240, y: 250, w: 200, h: 120, color: '#2f6fb7', width: 4, fill: '#d5e4ff' }, { type: 'stroke', tool: 'pen', x: 560, y: 480, w: 300, h: 60, color: '#174e39', width: 5, points: [0, 0, 150, 60, 300, 0] }] },
    { title: 'Two', template: 'ruled' },
  ]);
  await noor.visit(id);
  const { page } = noor;
  await noor.drag([340, 310], [440, 360]);
  const moved = await noor.stored(id, (b) => b.elements.some((e) => e.type === 'shape' && Math.abs(e.x - 340) < 3 && Math.abs(e.y - 300) < 3), 'the ellipse to be moved');
  assert.equal(moved.elements.length, 3);

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Control+v');
  const copied = await noor.stored(id, (b) => b.elements.filter((e) => e.pageId === pages[1].id).length === 3, 'copies on the second page');
  assert.equal(new Set(copied.elements.filter((e) => e.pageId === pages[1].id).map((e) => e.group)).size, 1, 'the copies are a group as well');

  await page.keyboard.press('PageUp');
  await page.keyboard.press('e');
  await noor.drag([700, 440], [700, 600]);
  await noor.stored(id, (b) => b.elements.filter((e) => e.pageId === pages[0].id).length === 2, 'the line to be erased');
});

scenario('pages are added, renamed, given other paper and deleted', async (join) => {
  const sam = await join('sam');
  await sam.signIn();
  const { id } = await notebook(await sam.token(), 'Pages', [{ title: 'One', elements: [words('First words')] }, { title: 'Two' }]);
  await sam.visit(id);
  const more = sam.page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: /^Options for/ });

  await sam.button('Add a page').click();
  await sam.page.getByRole('menuitem').first().click();
  await sam.stored(id, (b) => b.pages.length === 3);
  await more.first().click();
  await sam.item('Rename').click();
  await sam.page.keyboard.press('Control+a');
  await sam.page.keyboard.type('Chapter one');
  await sam.page.keyboard.press('Enter');
  await sam.stored(id, (b) => b.pages[0].title === 'Chapter one');
  await more.first().click();
  await sam.item('Change paper').click();
  await sam.page.getByRole('radio', { name: /^Weekly/ }).first().click();
  await sam.page.getByRole('button', { name: /weekly/ }).last().click();
  await sam.stored(id, (b) => /week/.test(b.pages[0].template));
  await more.first().click();
  await sam.item('Delete').click();
  await sam.stored(id, (b) => b.pages.length === 2 && !b.elements.length);
  await sam.page.getByRole('button', { name: 'Undo' }).last().click();
  await sam.stored(id, (b) => b.pages.length === 3 && b.elements.length === 1, 'the page to come back with its words');
});

scenario('pictures are put on a page and stay', async (join) => {
  const lee = await join('lee');
  await lee.signIn();
  const { id } = await notebook(await lee.token(), 'Pictures');
  await lee.visit(id);
  const picture = await lee.page.screenshot({ clip: { x: 0, y: 0, width: 640, height: 400 } });
  const [chooser] = await Promise.all([lee.page.waitForEvent('filechooser'), lee.page.getByRole('button', { name: /^Picture/ }).last().click()]);
  await chooser.setFiles({ name: 'leaf.png', mimeType: 'image/png', buffer: picture });
  const { elements } = await lee.stored(id, (b) => b.elements.length === 1);
  assert.equal(elements[0].type, 'image');
  assert.ok(Math.abs(elements[0].w / elements[0].h - 1.6) < 0.02, 'it keeps its shape');
  await lee.page.reload();
  await until(() => lee.page.evaluate(() => [...document.querySelectorAll('[data-testid=paper] image')].some((i) => /^(blob|data|http)/.test(i.getAttribute('href') ?? ''))), 'the picture to load again');
});

scenario('fingers draw and zoom on a tablet', async (join) => {
  const ada = await join('ada', TABLET);
  await ada.signIn();
  const { id } = await notebook(await ada.token(), 'Fingers');
  await ada.visit(id);
  await ada.button(/^Pen/).tap();
  const way = await ada.at([300, 300], [360, 360], [420, 300], [480, 360], [540, 300]);
  await ada.fingers(...way.map((p) => [p]));
  const { elements } = await ada.stored(id, (b) => b.elements.length === 1);
  assert.equal(elements[0].type, 'stroke');
  const width = async () => (await ada.page.locator('[data-testid=paper] svg').first().boundingBox()).width;
  const before = await width();
  await ada.fingers(...Array.from({ length: 12 }, (_, i) => [[500 - i * 8, 450], [620 + i * 8, 450]]));
  await until(async () => (await width()) > before * 1.8, 'the page to be larger');
  assert.equal((await ada.stored(id)).elements.length, 1, 'zooming does not draw');
});

scenario('a phone has every tool at the bottom', async (join) => {
  const ben = await join('ben', PHONE);
  await ben.signIn();
  const { id } = await notebook(await ben.token(), 'Pocket', [{ title: 'One', elements: [words('Hello')] }, { title: 'Two' }]);
  await ben.visit(id);
  await ben.button(/^Text/).tap();
  await ben.page.touchscreen.tap(...(await ben.at([300, 500])));
  await ben.page.keyboard.type('Written on the bus');
  await ben.page.keyboard.press('Escape');
  await ben.stored(id, (b) => b.elements.some((e) => e.text === 'Written on the bus'));
  await ben.button('Pages').tap();
  await ben.page.getByRole('button', { name: /02 Two/ }).first().tap();
  await until(() => ben.page.getByText('2 of 2').isVisible(), 'the second page');
});

scenario('changes made without a connection are sent later', async (join) => {
  const maya = await join('maya');
  await maya.signIn();
  const { id } = await notebook(await maya.token(), 'Tunnel');
  await maya.visit(id);
  await maya.context.setOffline(true);
  await maya.page.keyboard.press('p');
  await maya.drag([300, 300], [500, 400]);
  await maya.page.getByRole('status').getByText(/offline|not saved|on this device/i).first().waitFor();
  await maya.context.setOffline(false);
  await maya.stored(id, (b) => b.elements.length === 1, 'the line to arrive once there is a connection');

  // Also when nobody looks at the notebook anymore.
  await maya.context.setOffline(true);
  await maya.drag([300, 500], [500, 600]);
  await maya.button('Back to the shelf').click();
  await maya.button('New notebook').waitFor();
  await maya.context.setOffline(false);
  await maya.stored(id, (b) => b.elements.length === 2, 'the line from the notebook that was closed');

  // Signing out takes everything off this device, so it asks as long as something is only there.
  await maya.context.setOffline(true);
  await maya.button(/^Tunnel/).click();
  await maya.page.getByTestId('paper').waitFor();
  await maya.page.keyboard.press('p');
  await maya.drag([600, 500], [700, 600]);
  await maya.button('Back to the shelf').click();
  await maya.button('Your account').click();
  await maya.item('Sign out').click();
  await maya.page.getByText(/^Changes to one notebook have not reached the server yet\./).waitFor();
  await maya.button('Cancel').click();
  await maya.context.setOffline(false);
  await maya.button('Your account').click();
  await maya.item('Sign out').click();
  await maya.page.getByPlaceholder('Email address').waitFor();
  await maya.signIn();
  await maya.stored(id, (b) => b.elements.length === 3, 'the last line, which was sent before signing out');
}, { allow: /ERR_INTERNET_DISCONNECTED|WebSocket/ });

scenario('the last line before a tab is closed is not lost', async (join) => {
  const kai = await join('kai');
  await kai.signIn();
  const { id } = await notebook(await kai.token(), 'In a hurry');
  await kai.visit(id);
  await kai.page.keyboard.press('p');
  await kai.drag([240, 200], [320, 260], [400, 200]);
  await kai.page.reload();
  await kai.stored(id, (b) => b.elements.some((e) => e.type === 'stroke'), 'the line');
});

scenario('two people work on the same page at once', async (join) => {
  const [maya, noor] = await Promise.all([join('maya'), join('noor')]);
  await maya.signIn();
  const { id } = await notebook(await maya.token(), 'Together', [{ title: 'Shared', elements: [words('Our plan')] }]);
  await maya.call('PUT', `/notebooks/${id}/people`, { email: noor.email, role: 'editor' });
  await noor.signIn();
  await Promise.all([maya.visit(id), noor.visit(id)]);
  await maya.page.keyboard.press('t');
  await maya.page.mouse.click(...(await maya.at([300, 300])));
  await maya.page.keyboard.type('From Maya');
  await maya.page.keyboard.press('Escape');
  await noor.page.locator('[data-testid=paper]').getByText('From Maya').waitFor();
  await noor.page.keyboard.press('p');
  await noor.drag([300, 500], [500, 560]);
  await until(() => maya.page.locator('[data-testid=paper] svg > g').count().then((n) => n === 3), 'the line to show up on the other screen');
});
