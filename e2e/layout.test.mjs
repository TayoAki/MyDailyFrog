import assert from 'node:assert/strict';
import { scenario } from './helpers.mjs';

/** Runs in the browser. Finds words that are cut off or outside of the window, in whatever lies on top. */
function misfits() {
  const layers = [...document.querySelectorAll('[role=dialog], [role=menu]')].filter((e) => e.getBoundingClientRect().width);
  const pen = document.createElement('canvas').getContext('2d');
  const scrolls = (e) => e !== null && (/auto|scroll/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
  return [...(layers.at(-1) ?? document.body).querySelectorAll('*')].flatMap((e) => {
    if (!e.getBoundingClientRect().width || e.closest('svg')) return [];
    const style = getComputedStyle(e);
    if (e.matches('input')) {
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room = e.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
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
    const fits = async (what) => {
      await page.waitForTimeout(350); // Until it has come up.
      // How long an address is, nobody can know.
      const found = (await page.evaluate(misfits)).filter((words) => !words.includes('@'));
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
  });
