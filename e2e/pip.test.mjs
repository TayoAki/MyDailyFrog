import assert from 'node:assert/strict';
import { notebook, PHONE, scenario, until, words } from './helpers.mjs';

const field = (person) => person.page.getByRole('textbox', { name: /^Ask about|^What should Pip/ });
const ask = async (person, text) => {
  await field(person).fill(text);
  await person.button('Ask').click();
};

scenario('Pip draws on the page and writes a new one', async (join) => {
  const maya = await join('maya');
  await maya.signIn();
  const { id, pages } = await notebook(await maya.token(), 'Leaves', [{ title: 'Leaves', elements: [words('Light powers it')] }]);
  await maya.visit(id);
  await maya.button('Ask Pip').click();
  const [chooser] = await Promise.all([maya.page.waitForEvent('filechooser'), maya.button('Let Pip read a PDF or a picture').click()]);
  await chooser.setFiles({ name: 'Botany 03.png', mimeType: 'image/png', buffer: await maya.page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } }) });
  await maya.page.getByText('Botany 03.png').waitFor();
  await ask(maya, 'Draw a diagram of a leaf');
  await maya.button('Add to page').click();
  const drawn = await maya.stored(id, (b) => b.elements.length > 5);
  assert.ok(drawn.elements.every((e) => e.pageId === pages[0].id));
  assert.ok(drawn.elements.some((e) => e.text === 'Oxygen leaves'));

  // It is one step to undo.
  await maya.button('Undo').click();
  await maya.stored(id, (b) => b.elements.length === 1);

  await ask(maya, 'Make notes about this');
  await maya.button('Add as a new page').click();
  const noted = await maya.stored(id, (b) => b.pages.length === 2);
  assert.equal(noted.pages[1].title, 'Photosynthesis in short');
  await maya.page.getByTestId('paper').getByText('Light first, sugar').waitFor();

  // The conversation is still there later.
  await maya.page.reload();
  await maya.button('Ask Pip').click();
  await maya.page.getByText('Make notes about this').waitFor();
  assert.ok(await maya.page.getByText('Added', { exact: true }).count());
});

scenario('web research goes on the page with its source', async (join) => {
  const noor = await join('noor');
  await noor.signIn();
  const { id } = await notebook(await noor.token(), 'Research');
  await noor.visit(id);
  await noor.button('Ask Pip').click();
  await noor.page.getByRole('switch', { name: 'Let Pip search the web' }).click();
  await ask(noor, 'Where does the oxygen come from?');
  await noor.page.getByRole('link', { name: /OpenStax|Light-Dependent/ }).first().waitFor();
  await noor.button('Insert with citation').click();
  const { elements } = await noor.stored(id, (b) => b.elements.length > 0);
  assert.ok(elements.some((e) => /split water molecules/.test(e.text ?? '')));
  assert.ok(elements.some((e) => /openstax/i.test(JSON.stringify(e))), 'the source is on the page');
});

scenario('a question can be stopped, and tried again when something fails', async (join) => {
  const sam = await join('sam', PHONE);
  await sam.signIn();
  const { id } = await notebook(await sam.token(), 'Trouble');
  await sam.visit(id);
  await sam.button('Pip and voice notes').tap();
  await sam.item('Ask Pip').tap();
  await ask(sam, 'Something slow');
  await sam.page.getByText(/One step at a time/).first().waitFor();
  await sam.button('Stop').tap();
  await until(async () => (await field(sam).inputValue()) === 'Something slow', 'the question to come back');
  await ask(sam, 'Please fail');
  await sam.button('Try again').waitFor({ timeout: 20_000 });
  await ask(sam, 'Hello Pip');
  await sam.page.getByText(/Leaves take in carbon dioxide/).waitFor();
}, { allow: /status of 5\d\d/ });

scenario('a scheduled task adds a page by itself', async (join) => {
  const lee = await join('lee');
  await lee.signIn();
  const { id } = await notebook(await lee.token(), 'Weekly');
  await lee.visit(id);
  await lee.button('Ask Pip').click();
  await lee.button('Schedule').click();
  await lee.page.getByRole('textbox', { name: 'Task' }).fill('Find new studies on photosynthesis.');
  await lee.button(/^Repeat/).click();
  await lee.button(/^How often/).click();
  await lee.item('Every weekday').click();
  await lee.button('Save schedule').click();
  await until(async () => (await lee.call('GET', '/schedules')).schedules.length === 1, 'the task to be saved');
  const [task] = (await lee.call('GET', '/schedules')).schedules;
  assert.equal(task.timing.repeat, 'weekdays');
  assert.equal(task.timing.timezone, 'America/New_York');

  await lee.button('Schedule').click();
  await lee.button(/^Your tasks/).click();
  await lee.button('Options for this task').click();
  await lee.item('Do it now').click();
  const book = await lee.stored(id, (b) => b.pages.length === 2, 'the new page');
  assert.equal(book.pages[1].title, 'Photosynthesis this week');
  await lee.page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await lee.button(/^Your account, 1 new/).click();
  await lee.item(/^News from Pip/).click();
  await lee.page.getByText('Weekly').last().waitFor();
});
