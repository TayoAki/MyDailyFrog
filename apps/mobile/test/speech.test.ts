import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { wavSeconds } from '../../server/src/voice';
import { RATE, Speech, wav, type Piece } from '../src/voice/speech';

/** Something like a voice: a tone that swells and fades a few times a second. */
function talk(seconds: number, rate: number, loud: number, hiss: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const syllable = Math.max(0.05, Math.sin(2 * Math.PI * 4 * t));
    out[i] = loud * syllable * Math.sin(2 * Math.PI * 180 * t) + hiss * (Math.sin(i * 12.9898) * 43758.5453 % 1);
  }
  return out;
}

function hear(parts: [seconds: number, loud: number][], { rate = RATE, hiss = 0.001, chunk = 1111 } = {}): { pieces: Piece[]; levels: number[]; seconds: number } {
  const pieces: Piece[] = [];
  const levels: number[] = [];
  const speech = new Speech((p) => pieces.push(p), (l) => levels.push(l));
  for (const [seconds, loud] of parts) {
    const sound = talk(seconds, rate, loud, hiss);
    for (let i = 0; i < sound.length; i += chunk) speech.push(sound.subarray(i, i + chunk), rate);
  }
  speech.flush();
  return { pieces, levels, seconds: speech.seconds };
}

const length = (p: Piece) => p.samples.length / RATE;
const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

describe('listening', () => {
  it('cuts at pauses, says when each piece was said, and leaves out the silence', () => {
    const { pieces, seconds } = hear([[2, 0], [4, 0.2], [3, 0], [5, 0.2], [2, 0]]);
    assert.equal(pieces.length, 2);
    near(seconds, 16, 0.05);
    near(pieces[0]!.at, 1.7, 0.1);
    near(length(pieces[0]!), 4.5, 0.2);
    near(pieces[1]!.at, 8.7, 0.1);
    near(length(pieces[1]!), 5.5, 0.2);
  });

  it('works with every microphone rate', () => {
    for (const rate of [8000, 22_050, 44_100, 48_000]) {
      const { pieces, seconds } = hear([[1, 0], [4, 0.2], [2, 0]], { rate });
      assert.equal(pieces.length, 1, `${rate}`);
      near(seconds, 7, 0.05);
      near(length(pieces[0]!), 4.5, 0.2);
    }
  });

  it('hears soft voices, and makes them louder', () => {
    const { pieces } = hear([[2, 0], [3, 0.008], [2, 0]], { hiss: 0.0003 });
    assert.equal(pieces.length, 1);
    assert.ok(Math.max(...pieces[0]!.samples) > 2000);
  });

  it('hears a voice in a noisy room', () => {
    const { pieces } = hear([[3, 0], [4, 0.3], [3, 0]], { hiss: 0.03 });
    assert.equal(pieces.length, 1);
    near(length(pieces[0]!), 4.5, 0.4);
  });

  it('sends nothing for silence, hiss or a knock', () => {
    assert.equal(hear([[20, 0]], { hiss: 0 }).pieces.length, 0);
    assert.equal(hear([[20, 0]], { hiss: 0.02 }).pieces.length, 0);
    assert.equal(hear([[3, 0], [0.06, 0.6], [3, 0]]).pieces.length, 0);
  });

  it('cuts a long talk without a pause, and loses nothing of it', () => {
    const { pieces } = hear([[1, 0], [70, 0.2]]);
    assert.ok(pieces.length >= 3);
    for (const p of pieces) assert.ok(length(p) <= 24.1 && length(p) > 2, `${length(p)}`);
    for (const [i, p] of pieces.entries()) if (i) near(p.at, pieces[i - 1]!.at + length(pieces[i - 1]!), 0.001);
    near(pieces.reduce((n, p) => n + length(p), 0), 70.3, 0.2);
  });

  it('shows how loud it is ten times a second', () => {
    const { levels } = hear([[5, 0], [5, 0.2]]);
    assert.equal(levels.length, 100);
    assert.ok(levels.every((l) => l >= 0 && l <= 1));
    assert.ok(Math.max(...levels.slice(5, 48)) < 0.1);
    // It follows the syllables instead of being loud all the time.
    const voice = levels.slice(60);
    assert.ok(voice.filter((l) => l > 0.7).length >= 10);
    assert.ok(voice.filter((l) => l < 0.4).length >= 10);
  });

  it('shows a soft voice as lively as a loud one', () => {
    const [soft, loud] = [0.03, 0.3].map((l) => hear([[2, 0], [5, l]], { hiss: 0.0005 }).levels.slice(30));
    assert.ok(loud!.some((l) => l > 0.8));
    soft!.forEach((level, i) => near(level, loud![i]!, loud![i]! > 0.5 ? 0.12 : 0.25));
  });

  it('writes WAV files that the server can measure', () => {
    assert.equal(wavSeconds(wav(new Int16Array(RATE * 2.5))), 2.5);
  });
});
