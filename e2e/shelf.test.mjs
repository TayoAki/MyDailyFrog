import assert from 'node:assert/strict';
import { APP, call, OWN, PHONE, scenario, until } from './helpers.mjs';

scenario('someone new signs in and finds a first notebook', async (join) => {
  const maya = await join('maya');
  await maya.signIn();
  await maya.page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor();
  await maya.button(/^Plant biology, \d+ pages/).click();
  await maya.page.getByTestId('paper').waitFor();
  await maya.page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: /Photosynthesis/ }).first().waitFor();
  assert.match(await maya.page.title(), /Plant biology/);

  // The browser remembers who they are.
  await maya.page.reload();
  await maya.page.getByTestId('paper').waitFor();
  await maya.button('Back to the shelf').click();

  await maya.button('Options for Plant biology').click();
  await maya.item('Rename').click();
  await maya.page.getByRole('textbox', { name: 'Notebook name' }).fill('Botany');
  await maya.button('Rename').click();
  await maya.button(/^Botany/).waitFor();
  await until(async () => (await maya.call('GET', '/notebooks')).notebooks.some((n) => n.title === 'Botany'), 'the server to know the new name');

  await maya.button('Your account').click();
  await maya.item('Sign out').click();
  await maya.page.getByPlaceholder('Email address').waitFor();
  assert.equal(await maya.token(), null);
});

scenario('pressing Enter twice sends one code, because only the last one works', async (join) => {
  const rey = await join('rey');
  const { page } = rey;
  let codes = 0;
  page.on('request', (r) => (codes += r.url().endsWith('/api/auth/email') ? 1 : 0));
  await page.route('**/api/auth/email', async (route) => {
    await page.waitForTimeout(300);
    await route.continue();
  });
  await page.goto(APP);
  await page.getByPlaceholder('Email address').fill(rey.email);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.getByText(/Your code is \d{6}/).waitFor();
  assert.equal(codes, 1);
  // A new one can still be asked for.
  const second = page.waitForResponse('**/api/auth/email');
  await rey.button('Send a new code').click();
  assert.equal((await second).status(), 200);
  assert.equal(codes, 2);
});

scenario('a notebook is made, found, starred, thrown away and brought back', async (join) => {
  const noor = await join('noor');
  await noor.signIn();
  await noor.button('New notebook').click();
  await noor.page.getByRole('textbox', { name: 'Notebook name' }).fill('Frog pond');
  await noor.page.getByRole('radiogroup', { name: 'Cover' }).getByRole('radio').nth(2).click();
  await noor.button(/^First page: /).click();
  await noor.page.getByRole('radio', { name: /^Cornell/ }).click();
  await noor.button(/^Use cornell/).click();
  await noor.button('Create notebook').click();
  await noor.page.waitForURL('**/n/*');
  await noor.page.getByTestId('paper').waitFor();
  const id = noor.page.url().split('/').at(-1);
  const { pages } = await noor.stored(id);
  assert.equal(pages.length, 1);
  assert.match(pages[0].template, /cornell/);

  await noor.button('Back to the shelf').click();
  await noor.page.getByRole('textbox', { name: 'Search notebooks' }).fill('pond');
  await noor.button(/^Plant biology/).waitFor({ state: 'detached' });
  await noor.button(/^Frog pond/).waitFor();
  await noor.button('Clear search').click();

  await noor.button('Options for Frog pond').click();
  await noor.item('Add to favorites').click();
  await noor.page.getByRole('tab', { name: /^Favorites/ }).click();
  await noor.button(/^Frog pond/).waitFor();
  await noor.button('Options for Frog pond').click();
  await noor.item('Move to trash').click();
  await noor.page.getByRole('tab', { name: 'Trash' }).click();
  await noor.button('Options for Frog pond').click();
  await noor.item('Restore').click();
  await noor.page.getByRole('tab', { name: /^All/ }).click();
  await noor.button(/^Frog pond/).waitFor();
  await until(async () => (await noor.call('GET', '/notebooks')).notebooks.some((n) => n.id === id && n.favorite && !n.trashedAt), 'the server to know');
});

scenario('new notebooks can be kept on a server of one’s own', async (join) => {
  // A browser asks before it sends headers of its own to another server, so there are none here.
  const sam = await join('sam', { extraHTTPHeaders: {} });
  await sam.signIn();
  await sam.button('Your account').click();
  await sam.item('Settings').click();
  await sam.button('Connect your own server').click();
  await sam.page.getByRole('textbox', { name: 'Project URL' }).fill(OWN.url);
  await sam.page.getByLabel('Access token').fill('not-the-right-token');
  await sam.button('Test connection').click();
  await sam.page.getByRole('alert').waitFor();
  await sam.page.getByLabel('Access token').fill(OWN.token);
  await sam.button('Test connection').click();
  await sam.page.getByText(/^Connected as owner@/).waitFor();
  await sam.button('Use this server').click();
  await sam.button('Done').click();

  await sam.button('New notebook').click();
  await sam.page.getByRole('textbox', { name: 'Notebook name' }).fill('At home');
  await sam.button('Create notebook').click();
  await sam.page.getByTestId('paper').waitFor();
  await until(async () => (await call(OWN.token, 'GET', '/notebooks', undefined, OWN.url)).notebooks.some((n) => n.title === 'At home'), 'the notebook to be on the own server');
  assert.ok(!(await sam.call('GET', '/notebooks')).notebooks.some((n) => n.title === 'At home'), 'and not in the cloud');

  // It cannot be reached while something new is written, so disconnecting would lose that.
  await sam.settled();
  await sam.page.route(`${OWN.url}/**`, (route) => route.abort('internetdisconnected'));
  await sam.page.keyboard.press('p');
  await sam.drag([300, 300], [500, 400]);
  await sam.button('Back to the shelf').click();
  await sam.button('Your account').click();
  await sam.item('Settings').click();
  await sam.button('Manage your own server').click();
  await sam.button('Disconnect').click();
  await sam.page.getByText(/^Changes to one notebook have not reached your server yet\./).waitFor();
  await sam.button('Cancel').click();
  await sam.page.unroute(`${OWN.url}/**`);
  await sam.button('Disconnect').click();
  await sam.page.getByText(/^Its notebooks stay there/).waitFor();
  await sam.page.getByRole('button', { name: 'Disconnect' }).last().click();
  await sam.button('Connect your own server').waitFor();
  await sam.button('Done').click();
  await until(async () => !(await sam.button(/^At home/).isVisible()), 'the notebook to leave the shelf');
  const { notebooks } = await call(OWN.token, 'GET', '/notebooks', undefined, OWN.url);
  const { elements } = await call(OWN.token, 'GET', `/notebooks/${notebooks.find((n) => n.title === 'At home').id}/changes?since=0`, undefined, OWN.url);
  assert.equal(elements.length, 1, 'the line went there first');
}, { allow: /status of 401|ERR_INTERNET_DISCONNECTED|WebSocket/ });

scenario('the shelf works on a phone', async (join) => {
  const lee = await join('lee', PHONE);
  await lee.signIn();
  await lee.button('Search notebooks').tap();
  await lee.page.getByRole('textbox', { name: 'Search notebooks' }).fill('chlorophyll');
  await lee.page.getByText('Plant biology').first().waitFor();
  await lee.button('Clear search').tap();
  await lee.button('New notebook').tap();
  await lee.page.getByRole('textbox', { name: 'Notebook name' }).fill('Pocket');
  await lee.button('Create notebook').tap();
  await lee.page.getByTestId('paper').waitFor();
  const wide = await lee.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.equal(wide, 0, 'nothing sticks out at the side');
});
