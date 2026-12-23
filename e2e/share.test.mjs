import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP, notebook, scenario, until, words } from './helpers.mjs';

const BOOK = [{ title: 'Plan', elements: [words('Bring boots')] }, { title: 'List', template: 'ruled' }];

scenario('somebody invited finds the notebook on their shelf', async (join) => {
  const [maya, noor] = await Promise.all([join('maya'), join('noor')]);
  await maya.signIn();
  const { id } = await notebook(await maya.token(), 'Field trip', BOOK);
  await maya.visit(id);
  await maya.button('Share').click();
  await maya.page.getByRole('textbox', { name: 'Email address' }).fill(noor.email);
  await maya.button(/^What they can do/).click();
  await maya.item(/^Can view/).click();
  await maya.button('Invite').click();
  await maya.page.getByText(noor.email).first().waitFor();

  await noor.signIn();
  await noor.button(/^Field trip/).click();
  await noor.page.getByTestId('paper').getByText('Bring boots').waitFor();
  assert.equal(await noor.page.getByRole('toolbar', { name: 'Tools' }).count(), 0, 'a reader has no tools');

  // From reader to writer, without opening the notebook again.
  await maya.button(new RegExp(`^${noor.email.split('@')[0]}.*Can view`)).click();
  await maya.item('Can edit').click();
  await noor.page.getByRole('toolbar', { name: 'Tools' }).waitFor();
});

scenario('a link opens the notebook without an account', async (join) => {
  const [maya, guest] = await Promise.all([join('maya'), join('guest')]);
  await maya.signIn();
  const { id } = await notebook(await maya.token(), 'Open door', BOOK);
  await maya.visit(id);
  await maya.button('Share').click();
  await maya.button(/^Anyone with the link/).click();
  await maya.item('Anyone with the link can view').click();
  await maya.button('Copy link').waitFor();
  const { link } = await maya.call('GET', `/notebooks/${id}/sharing`);
  await guest.page.goto(`${APP}/s/${link.token}`);
  await guest.page.getByTestId('paper').getByText('Bring boots').waitFor();
  assert.equal(await guest.page.getByRole('toolbar', { name: 'Tools' }).count(), 0);

  // Signing in keeps it.
  await guest.button('Sign in to keep it').click();
  await guest.signIn(null);
  await guest.page.waitForURL(`**/n/${id}`);
  await until(async () => (await guest.call('GET', '/notebooks')).notebooks.some((n) => n.id === id), 'it to be on the shelf');

  // A closed door stays closed.
  await maya.button(/^Anyone with the link/).click();
  await maya.item('Only the people above').click();
  const late = await join('late');
  await until(async () => (await maya.call('GET', `/notebooks/${id}/sharing`)).link.access === 'off', 'the link to end');
  await late.page.goto(`${APP}/s/${link.token}`);
  await late.page.getByText('This link has ended').waitFor();
}, { allow: /status of 404/ });

scenario('a notebook is exported as a PDF, a picture and an archive', async (join) => {
  const sam = await join('sam');
  await sam.signIn();
  const { id } = await notebook(await sam.token(), 'Paperwork', BOOK);
  await sam.visit(id);
  const save = async (format) => {
    await sam.button('Notebook options').or(sam.button(/^Options for Paperwork|^Paperwork/)).first().click();
    await sam.item('Export').click();
    await sam.page.getByRole('radio', { name: new RegExp(`^${format}`) }).click();
    const [file] = await Promise.all([sam.page.waitForEvent('download'), sam.button(`Export ${format}`).click()]);
    assert.equal(file.suggestedFilename(), `Paperwork.${format.toLowerCase()}`);
    return fs.readFileSync(await file.path());
  };
  const pdf = await save('PDF');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 5000);
  const png = await save('PNG');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.ok(png.readUInt32BE(16) >= 1190, 'sharp enough to print');
  const zip = await save('ZIP');
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
});
