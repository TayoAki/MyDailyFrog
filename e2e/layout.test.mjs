import assert from 'node:assert/strict';
import { APP, PHONE, scenario } from './helpers.mjs';

/** Runs in the browser. Finds words that are cut off or outside of the window, in whatever lies on top. */
function misfits() {
  const layers = [...document.querySelectorAll('[role=dialog], [role=menu]')].filter((e) => e.getBoundingClientRect().width);
  const pen = document.createElement('canvas').getContext('2d');
  const scrolls = (e) => e !== null && (/auto|scroll/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
  return [...(layers.at(-1) ?? document.body).querySelectorAll('*')].flatMap((e) => {
    if (!e.getBoundingClientRect().width || e.closest('svg')) return [];
    const style = getComputedStyle(e);
    if (e.matches('input')) {
      if (e.value) return [];
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room = e.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return pen.measureText(e.placeholder).width > room + 1 ? [e.placeholder] : [];
    }
    if (![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.data.trim())) return [];
    const words = document.createRange();
    words.selectNodeContents(e);
    const { left, right } = words.getBoundingClientRect();
    const cut = style.overflowX === 'hidden' && e.scrollWidth > e.clientWidth + 1;
    const outside = (left < -1 || right > innerWidth + 1) && !scrolls(e);
    return cut || outside ? [e.textContent] : [];
  });
}

const SIZES = [
  ['a small phone', { width: 360, height: 740, touch: true }],
  ['a small tablet', { width: 744, height: 1133, touch: true }],
  ['a narrow window', { width: 1024, height: 700 }],
];

for (const [name, size] of SIZES)
  scenario(`everything fits on ${name}`, async (join) => {
    const ivy = await join('ivy', size);
    const { page, button, item } = ivy;
    const fits = async (what, except = []) => {
      await page.waitForTimeout(350); // Until it has come up.
      // How long an address is, nobody can know.
      const found = (await page.evaluate(misfits)).filter((words) => !['@', ...except].some((part) => words.includes(part)));
      assert.deepEqual(found, [], `these words of ${what} fit`);
    };
    const back = async (times) => {
      for (let i = 0; i < times; i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
      }
    };

    await ivy.signIn();
    await button(/^Plant biology/).waitFor();
    await fits('the shelf');
    await button('New notebook').click();
    await fits('a new notebook');
    await button(/^First page: /).click();
    await fits('the templates');
    await back(2);

    await button('Your account').click();
    await fits('the account menu');
    await item('Settings').click();
    await fits('the settings');
    await button('Connect your own server').click();
    await fits('connecting a server');
    await back(2);

    await button('Options for Plant biology').click();
    await item('Share').click();
    await fits('sharing');
    await button('Export a copy').click();
    await fits('exporting');
    await back(2);

    await button(/^Plant biology, /).click();
    await page.getByTestId('paper').waitFor();
    await fits('a notebook');
    const phone = size.width < 700;
    await button(phone ? 'Pip and voice notes' : 'Voice notes').click();
    if (phone) await item(/^Voice notes/).click();
    await fits('voice notes');
    await button('Close').click();
    await button(phone ? 'Pip and voice notes' : 'Ask Pip').click();
    if (phone) await item(/^Ask Pip/).click();
    await fits('Ask Pip');
    await button('Schedule').click();
    await button(/^Repeat/).click();
    await fits('a scheduled task');

    // The planner, with long words in every place.
    await page.goto(`${APP}/plan`);
    const field = page.getByRole('textbox', { name: 'Add something to your planner' });
    await field.waitFor();
    await fits('an empty day');
    const long = ['Parent-teacher conference', 'Understanding thermodynamics', 'Neighborhood volunteers', 'Photosynthesis extracurriculars'];
    await page.getByRole('textbox', { name: 'Name the frog of the day' }).fill(long[3]);
    await page.keyboard.press('Enter');
    for (const words of [`${long[0]} every weekday 11:45pm for 10 min`, long[1], `${long[2]} someday`]) {
      await field.fill(words);
      await fits('what was understood');
      await field.press('Enter');
    }
    await fits('a full day');
    await button('Next day').click();
    await fits('the next day');
    await page.getByRole('radio', { name: 'Week' }).click();
    await fits('a week');
    await page.getByRole('radio', { name: 'Month' }).click();
    // In a month there is only room for how something begins.
    await fits('a month', long);
    await button(/Choose another day$/).click();
    await fits('the calendar');
    await back(1);
    await page.getByRole('radio', { name: 'Day' }).click();
    await button(/^Edit Parent-teacher/).click();
    await fits('something that repeats');
    await button(/^Time: /).click();
    await fits('choosing a time');
    await back(1);
    await button('Delete').click();
    await fits('what to delete');
    await back(2);
    await button('Plan with Pip').click();
    await fits('Plan with Pip');
    await page.getByRole('textbox', { name: 'What do you want to plan?' }).fill('My exam is in a week');
    await button('Ask').click();
    await button('Add to planner').waitFor();
    await fits('a plan by Pip');
  });

scenario('a menu closes when the phone is turned, and opens again inside of the window', async (join) => {
  const { page, button, item, signIn } = await join('ivy', PHONE);
  await signIn();
  await button('Options for Plant biology').click();
  await item('Rename').waitFor();
  // The on-screen keyboard only takes some of the height.
  await page.setViewportSize({ width: PHONE.width, height: 600 });
  await page.waitForTimeout(350);
  assert.ok(await item('Rename').isVisible(), 'the menu is still open');
  await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
  await item('Rename').waitFor({ state: 'hidden' });
  await button('Options for Plant biology').click();
  await item('Rename').waitFor();
  const menu = await page.getByRole('menu').boundingBox();
  assert.ok(menu.y >= 0 && menu.y + menu.height <= PHONE.width, `all of the menu can be seen, ${JSON.stringify(menu)}`);
});
