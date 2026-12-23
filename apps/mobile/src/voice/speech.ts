/** Speech is sent as 16 kHz mono, which is all that transcription uses. */
export const RATE = 16_000;
/** 20 milliseconds. Loudness is measured in steps of this. */
const FRAME = 320;
const PER_SECOND = RATE / FRAME;

/** Kept before the first loud sound, so a soft first letter is not lost. */
const LEAD = 0.3 * PER_SECOND;
/** Kept after the last one. */
const TAIL = 0.24 * PER_SECOND;
/** Less than this was a knock or a cough. */
const LEAST = 0.18 * PER_SECOND;
const MOST = 24 * PER_SECOND;
/** Below this it is silence on any microphone. */
const SILENCE = 0.0012;

/** The background is as loud as the quietest moment of the last few seconds. */
const WINDOWS = 9;
const WINDOW = 0.5 * PER_SECOND;

/** Levels for the picture of the sound come ten times a second. */
const PER_LEVEL = PER_SECOND / 10;

export interface Piece {
  /** Seconds from the start of the recording, without pauses. */
  at: number;
  samples: Int16Array<ArrayBuffer>;
}

/** How long a silence ends a piece. Long pieces are cut sooner, so the text keeps coming. */
function patience(frames: number): number {
  const seconds = frames / PER_SECOND;
  return (seconds < 3 ? 1 : seconds < 8 ? 0.7 : seconds < 14 ? 0.4 : 0.2) * PER_SECOND;
}

/**
 * Listens to a microphone: says how loud it is, and cuts what is said into pieces at the pauses.
 * Silence in between is left out, because nobody has to write that down.
 */
export class Speech {
  /** Frames heard so far, in all. */
  private frames = 0;
  private rest = new Float32Array(0);
  /** Where the next output sample starts between the input samples. */
  private phase = 0;
  private frame = new Float32Array(FRAME);
  private filled = 0;

  private lead: Float32Array[] = [];
  private piece: Float32Array[] = [];
  private loudness: number[] = [];
  private startedAt = 0;
  private quiet = 0;
  private voiced = 0;

  private lows: number[] = [];
  private low = Infinity;
  private lowFor = 0;
  private peak = 0.02;
  private level = 0;
  private levelFor = 0;

  constructor(
    private onPiece: (piece: Piece) => void,
    private onLevel: (level: number) => void = () => {},
  ) {}

  get seconds(): number {
    return this.frames / PER_SECOND;
  }

  /** Takes samples between -1 and 1 at any rate. */
  push(input: Float32Array, rate: number): void {
    const step = rate / RATE;
    if (step === 1) {
      for (const s of input) this.sample(s);
      return;
    }
    // Every output sample is the average of the input samples it covers.
    const all = new Float32Array(this.rest.length + input.length);
    all.set(this.rest);
    all.set(input, this.rest.length);
    let from = this.phase;
    while (from + step <= all.length) {
      const to = from + step;
      let sum = 0;
      for (let i = Math.floor(from); i < to; i++) sum += all[i]! * (Math.min(i + 1, to) - Math.max(i, from));
      this.sample(sum / step);
      from = to;
    }
    const kept = Math.floor(from);
    this.rest = all.slice(kept);
    this.phase = from - kept;
  }

  /** The recording stopped, so what is left is a piece as well. */
  flush(): void {
    if (this.piece.length) this.cut(this.piece.length, true);
    this.rest = new Float32Array(0);
    this.phase = 0;
    this.filled = 0;
    this.lead = [];
  }

  private sample(s: number): void {
    this.frame[this.filled++] = s;
    if (this.filled < FRAME) return;
    this.filled = 0;
    const frame = this.frame;
    this.frame = new Float32Array(FRAME);
    this.hear(frame);
  }

  private hear(frame: Float32Array): void {
    let sum = 0;
    for (const s of frame) sum += s * s;
    const loud = Math.sqrt(sum / FRAME);
    const background = this.background(loud);
    const voice = loud > Math.max(SILENCE, background * 2.6);
    this.frames++;
    this.show(loud, background);

    if (!this.piece.length) {
      this.lead.push(frame);
      if (this.lead.length > LEAD) this.lead.shift();
      if (!voice) return;
      this.piece = this.lead;
      this.loudness = this.piece.map(() => 0);
      this.loudness[this.loudness.length - 1] = loud;
      this.lead = [];
      this.startedAt = this.frames - this.piece.length;
      this.quiet = 0;
      this.voiced = 1;
      return;
    }
    this.piece.push(frame);
    this.loudness.push(loud);
    if (voice) {
      this.quiet = 0;
      this.voiced++;
    } else this.quiet++;

    if (this.quiet >= patience(this.piece.length - this.quiet)) this.cut(this.piece.length - this.quiet + TAIL, true);
    else if (this.piece.length >= MOST) this.cut(this.quietest(), false);
  }

  private background(loud: number): number {
    this.low = Math.min(this.low, loud);
    if (++this.lowFor >= WINDOW) {
      this.lows.push(this.low);
      if (this.lows.length > WINDOWS) this.lows.shift();
      this.low = Infinity;
      this.lowFor = 0;
    }
    return Math.min(this.low, ...this.lows);
  }

  /** Compared with the loudest moment of the last seconds, so soft voices make a lively picture too. */
  private show(loud: number, background: number): void {
    this.level += loud / PER_LEVEL;
    this.peak = Math.max(this.peak * 0.998, SILENCE * 8);
    if (++this.levelFor < PER_LEVEL) return;
    this.peak = Math.max(this.peak, this.level);
    const floor = Math.max(background, SILENCE) * 2;
    this.onLevel(Math.min(1, Math.max(0, (this.level - floor) / (this.peak - Math.min(floor, this.peak / 2)))) ** 0.9);
    this.level = 0;
    this.levelFor = 0;
  }

  /** Someone talks on and on, so the piece ends at the softest moment of its last seconds. */
  private quietest(): number {
    const { loudness } = this;
    let best = loudness.length;
    let least = Infinity;
    for (let i = loudness.length - 5 * PER_SECOND; i < loudness.length - 5; i++) {
      const sum = loudness[i - 2]! + loudness[i - 1]! + loudness[i]! + loudness[i + 1]! + loudness[i + 2]!;
      if (sum <= least) {
        least = sum;
        best = i;
      }
    }
    return best;
  }

  /** Ends the piece after so many frames. Without a pause, what follows is the start of the next one. */
  private cut(frames: number, pause: boolean): void {
    const { piece, startedAt, voiced } = this;
    const end = Math.min(frames, piece.length);
    const after = piece.slice(end);
    if (pause) {
      this.piece = [];
      this.lead = after.slice(-LEAD);
      this.quiet = 0;
    } else {
      this.piece = after;
      this.loudness = this.loudness.slice(end);
      this.startedAt = startedAt + end;
      this.quiet = Math.min(this.quiet, after.length);
      this.voiced = after.length;
    }
    if (voiced < LEAST) return;

    const samples = new Int16Array(end * FRAME);
    let most = 0;
    for (let f = 0; f < end; f++) for (const s of piece[f]!) most = Math.max(most, Math.abs(s));
    // Phones record softly. Speech that fills the range is understood better.
    const gain = 32767 * Math.min(10, Math.max(1, 0.7 / Math.max(most, 1e-4)));
    for (let f = 0; f < end; f++) for (let i = 0; i < FRAME; i++) samples[f * FRAME + i] = Math.max(-32768, Math.min(32767, Math.round(piece[f]![i]! * gain)));
    this.onPiece({ at: startedAt / PER_SECOND, samples });
  }
}

/** A WAV file with 16-bit mono sound. */
export function wav(samples: Int16Array, rate = RATE): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  v.setUint32(4, out.length - 8, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, samples[i]!, true);
  return out;
}
