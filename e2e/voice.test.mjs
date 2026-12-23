import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { notebook, OUTPUT, PHONE, scenario, words } from './helpers.mjs';

/** Sound with the rhythm of speech: sentences of a few seconds with pauses in between. */
function speech(seconds, rate = 48_000) {
  const samples = new Int16Array(seconds * rate);
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const talking = t % 4.6 < 3.7;
    const syllable = Math.max(0, Math.sin(t * Math.PI * 2 * 2.1)) ** 0.6;
    const voice = Math.sin(t * Math.PI * 2 * 140) * 0.6 + Math.sin(t * Math.PI * 2 * 410) * 0.3 + Math.sin(t * Math.PI * 2 * 1200) * 0.1;
    samples[i] = Math.round((talking ? voice * syllable * 0.45 : Math.sin(i * 12.9898) * 0.0008) * 32_767);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + samples.byteLength, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([head, Buffer.from(samples.buffer)]);
}

fs.mkdirSync(OUTPUT, { recursive: true });
const SOUND = path.join(OUTPUT, 'speech.wav');
fs.writeFileSync(SOUND, speech(23));
const MICROPHONE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${SOUND}`];

scenario('a lecture is written down while it is recorded', async (join) => {
  const maya = await join('maya', { args: MICROPHONE, permissions: ['microphone'] });
  await maya.signIn();
  const { id } = await notebook(await maya.token(), 'Lecture', [{ title: 'Leaves', elements: [words('Notes')] }]);
  await maya.visit(id);
  await maya.button('Voice notes').click();
  await maya.button('Record').click();
  await maya.page.getByRole('status', { name: 'Recording' }).waitFor();
  await maya.page.getByText('Chlorophyll absorbs light').waitFor({ timeout: 20_000 });

  // It goes on while the panel is closed.
  await maya.button('Close').click();
  await maya.button(/^Voice notes, recording/).click();
  await maya.page.getByText('Most leaves look green').waitFor({ timeout: 20_000 });
  await maya.button('Pause').click();
  await maya.button('Go on').waitFor();
  await maya.button('Finish').click();
  await maya.button('Add to page').click();
  const { elements } = await maya.stored(id, (b) => b.elements.length > 1);
  assert.ok(elements.some((e) => /Chlorophyll absorbs light/.test(e.text ?? '')));
  const { notes } = await maya.call('GET', `/notebooks/${id}/voice`);
  assert.equal(notes.length, 1);
  assert.ok(notes[0].lines.length >= 2);
});

scenario('without a microphone it says what to do', async (join) => {
  const ben = await join('ben', PHONE);
  await ben.signIn();
  const { id } = await notebook(await ben.token(), 'Quiet');
  await ben.page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await ben.visit(id);
  await ben.button('Pip and voice notes').tap();
  await ben.item('Voice notes').tap();
  await ben.button('Record').tap();
  await ben.page.getByText(/microphone/i).first().waitFor();
  assert.equal((await ben.call('GET', `/notebooks/${id}/voice`)).notes.length, 0, 'nothing empty is left behind');
});
