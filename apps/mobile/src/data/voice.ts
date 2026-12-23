import { newId, type Id, type VoiceLine, type VoiceNote } from '@frog/core';
import { createStore } from 'zustand/vanilla';
import { dropSpeech, keepSpeech, readSpeech } from '@/data/files';
import { onSession } from '@/data/session';
import { keys, load, save } from '@/lib/kv';
import { openMicrophone, type Microphone } from '@/voice/microphone';
import { Speech, wav, type Piece } from '@/voice/speech';
import { api, ApiError } from './api';
import type { Notebook } from './notebook';

/** A piece of speech that has not been written down yet. */
interface Part {
  n: number;
  at: number;
  language: string;
}

/** A recording that the server does not have in full. */
interface Kept {
  id: Id;
  pageId: Id;
  language: string;
  seconds: number;
  createdAt: number;
  lines: VoiceLine[];
  parts: Part[];
  /** Number of the next piece. */
  next: number;
  finished: boolean;
}

/** `waiting` counts the pieces that are not written down yet. */
export type Note = VoiceNote & { waiting: number };

export interface VoiceState {
  /** From the server, newest first. Null until they have been loaded. */
  notes: VoiceNote[] | null;
  /** Why there are none to show. */
  problem: string | null;
  kept: Kept[];
  /** The recording under way. It is also in `kept`. */
  take: Id | null;
  /** Off while the recording is paused. */
  mic: 'off' | 'starting' | 'on';
  seconds: number;
  language: string;
  /** Why the microphone is off. */
  trouble: string | null;
  /** Why no text comes. */
  stuck: string | null;
}

const LANGUAGE = 'voice/language';
/** Enough for the widest panel. */
const LEVELS = 90;
const FLAT = Array.from({ length: LEVELS }, () => 0);
const MAX_TRIES = 6;

const say = (error: unknown): string => (error instanceof ApiError ? error.message : 'Something went wrong. Try again.');

/**
 * Voice notes of one notebook. What is said is cut into pieces at the pauses. Every piece is stored
 * on the device before it is sent, and only dropped once it has been written down. So a recording
 * survives a lost connection or a crash, and it goes on while the panel is closed.
 */
export class Voice {
  readonly store = createStore<VoiceState>(() => ({ notes: null, problem: null, kept: [], take: null, mic: 'off', seconds: 0, language: 'auto', trouble: null, stuck: null }));
  /** How loud it was in the last seconds. On its own, because it changes ten times a second. */
  readonly levels = createStore<number[]>(() => FLAT);

  private microphone: Microphone | null = null;
  private speech: Speech | null = null;
  /** Recordings that the server knows about. */
  private known = new Set<Id>();
  /** Pieces that could not be stored on the device. */
  private loose = new Map<string, Uint8Array<ArrayBuffer>>();
  private ready: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private storing: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private closed = false;

  constructor(public notebook: Notebook) {}

  get state(): VoiceState {
    return this.store.getState();
  }
  private set(change: Partial<VoiceState>): void {
    this.store.setState(change);
  }
  private get key(): string {
    return `nb/${this.notebook.id}/voice`;
  }

  // Stored on the device

  private open(): Promise<void> {
    this.ready ??= (async () => {
      const [notes, kept, language] = await Promise.all([load<VoiceNote[]>(`${this.key}/notes`), load<Kept[]>(this.key), load<string>(LANGUAGE)]);
      this.set({
        notes: this.state.notes ?? notes,
        // The app was closed during these, so nothing is added to them any more.
        kept: [...this.state.kept, ...(kept ?? []).map((k) => ({ ...k, finished: true }))],
        language: language ?? this.state.language,
      });
    })();
    return this.ready;
  }

  private keep(kept: Kept[]): void {
    // After signing out nothing may be stored any more.
    if (this.closed) return;
    this.set({ kept });
    void save({ [this.key]: kept }).catch(console.warn);
  }
  private patch(id: Id, change: (k: Kept) => Partial<Kept>): void {
    this.keep(this.state.kept.map((k) => (k.id === id ? { ...k, ...change(k) } : k)));
  }
  private keepNotes(notes: VoiceNote[]): void {
    if (this.closed) return;
    this.set({ notes, problem: null });
    void save({ [`${this.key}/notes`]: notes }).catch(console.warn);
  }

  /** Loads the notes, and goes on with what was left from last time. */
  async refresh(): Promise<void> {
    await this.open();
    this.run();
    try {
      this.keepNotes(await api.voiceNotes(this.notebook.remote, this.notebook.id));
    } catch (error) {
      if (this.state.notes) return;
      // A new notebook may not have reached the server.
      if (error instanceof ApiError && error.status === 404) this.set({ notes: [] });
      else this.set({ problem: say(error) });
    }
  }

  /** Sends what an earlier recording left behind, without asking for anything else. */
  async resume(): Promise<void> {
    await this.open();
    if (this.state.kept.length) this.run();
  }

  /** The connection may be back. What is on its way could still fail. */
  async askAgain(): Promise<void> {
    await this.running;
    this.failures = 0;
    await this.resume();
  }

  // Recording

  /** Starts a recording, or goes on with the paused one. */
  async record(pageId: Id): Promise<void> {
    if (this.state.mic !== 'off') return;
    this.set({ mic: 'starting', trouble: null });
    await this.open();
    try {
      const microphone = await openMicrophone(
        (samples, rate) => this.speech?.push(samples, rate),
        (why) => {
          this.pause();
          this.set({ trouble: why });
        },
      );
      if (this.closed) return microphone.stop();
      this.microphone = microphone;
    } catch (error) {
      this.set({ mic: 'off', trouble: say(error) });
      return;
    }
    if (!this.state.take) {
      const id = newId();
      this.speech = new Speech(
        (piece) => this.add(id, piece),
        (level) => this.show(level),
      );
      this.levels.setState(FLAT, true);
      this.set({ take: id, seconds: 0 });
      this.keep([{ id, pageId, language: this.state.language, seconds: 0, createdAt: Date.now(), lines: [], parts: [], next: 0, finished: false }, ...this.state.kept]);
    }
    this.set({ mic: 'on' });
    this.run();
  }

  private show(level: number): void {
    this.levels.setState([...this.levels.getState().slice(1), level], true);
    const seconds = Math.floor(this.speech?.seconds ?? 0);
    if (seconds !== this.state.seconds) this.set({ seconds });
  }

  private add(id: Id, piece: Piece): void {
    const n = this.state.kept.find((k) => k.id === id)?.next;
    if (n === undefined) return;
    const part: Part = { n, at: piece.at, language: this.state.language };
    this.patch(id, () => ({ next: n + 1 }));
    // One after the other, so the pieces are listed in the order they were said.
    this.storing = this.storing.then(async () => {
      if (this.closed) return;
      const key = `${id}-${n}`;
      const data = wav(piece.samples);
      try {
        await keepSpeech(key, data);
      } catch (error) {
        console.warn(error);
        this.loose.set(key, data);
      }
      this.patch(id, (k) => ({ parts: [...k.parts, part], seconds: Math.max(k.seconds, piece.at + piece.samples.length / 16_000) }));
      this.run();
    });
  }

  /** Lets go of the microphone. */
  pause(): void {
    this.microphone?.stop();
    this.microphone = null;
    this.speech?.flush();
    this.set({ mic: 'off' });
  }

  /** Ends the recording. Its last words may still be written down after this. */
  async finish(): Promise<Id | null> {
    const { take } = this.state;
    if (!take) return null;
    const seconds = this.speech?.seconds ?? 0;
    this.pause();
    this.speech = null;
    this.set({ take: null, seconds: 0, trouble: null });
    this.levels.setState(FLAT, true);
    await this.storing;
    this.patch(take, () => ({ finished: true, seconds }));
    const heard = this.state.kept.find((k) => k.id === take)?.next;
    if (!heard) {
      await this.remove(take);
      return null;
    }
    this.run();
    return take;
  }

  setLanguage(language: string): void {
    this.set({ language });
    void save({ [LANGUAGE]: language }).catch(console.warn);
  }

  // Writing it down

  /** Works through everything that is waiting, one piece at a time: each one is understood better with the words before it. */
  private run(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.running ??= this.work().finally(() => {
      this.running = null;
      // Something came in just before it ended.
      if (!this.timer && !this.closed && this.job()) this.run();
    });
  }

  private halted = new Set<Id>();
  /** What can be sent now. Recordings that the server refused wait until the notebook is opened again. */
  private job(): Kept | undefined {
    return this.state.kept.find((k) => !this.halted.has(k.id) && (!this.known.has(k.id) || k.parts.length > 0 || k.finished));
  }

  private async work(): Promise<void> {
    for (let job = this.job(); job && !this.closed; job = this.job()) {
      try {
        await this.send(job);
        this.failures = 0;
        if (this.state.stuck) this.set({ stuck: null });
      } catch (error) {
        if (this.closed || !this.recover(error, job)) return;
      }
    }
  }

  private async send(job: Kept): Promise<void> {
    const { remote, id: notebook } = this.notebook;
    if (!this.known.has(job.id)) {
      // The page it belongs to has to be there first.
      await this.notebook.send();
      await api.startVoice(remote, notebook, { id: job.id, pageId: job.pageId, language: job.language });
      this.known.add(job.id);
      return;
    }
    const [part] = job.parts;
    if (part) {
      const key = `${job.id}-${part.n}`;
      const data = this.loose.get(key) ?? (await readSpeech(key));
      const line = data && (await api.sendVoice(remote, notebook, job.id, part, data));
      await this.written(job, part, line);
      return;
    }
    const note = await api.finishVoice(remote, notebook, job.id, job.seconds);
    this.forget(job.id);
    if (note.lines.length) this.keepNotes([note, ...(this.state.notes ?? []).filter((n) => n.id !== note.id)]);
  }

  private async written(job: Kept, part: Part, line: VoiceLine | null): Promise<void> {
    this.patch(job.id, (k) => ({ parts: k.parts.filter((p) => p.n !== part.n), lines: line ? [...k.lines, line].sort((a, b) => a.at - b.at) : k.lines }));
    this.loose.delete(`${job.id}-${part.n}`);
    await dropSpeech([`${job.id}-${part.n}`]).catch(console.warn);
  }

  private forget(id: Id): void {
    const keys = (this.state.kept.find((k) => k.id === id)?.parts ?? []).map((p) => `${id}-${p.n}`);
    this.keep(this.state.kept.filter((k) => k.id !== id));
    for (const k of keys) this.loose.delete(k);
    void dropSpeech(keys).catch(console.warn);
  }

  /** Decides what to do after an error. True to go on with the next thing right away. */
  private recover(error: unknown, job: Kept): boolean {
    if (!(error instanceof ApiError)) console.error(error);
    const { status, code } = error instanceof ApiError ? error : { status: 500, code: 'failed' };
    // A new notebook may not have reached the server yet.
    const early = this.notebook.unsent && this.notebook.state.status !== 'missing';
    if (status === 404 && !early) {
      // The notebook or the note was deleted, so there is nowhere to write it.
      if (this.state.take === job.id) {
        this.speech = null;
        this.pause();
        this.set({ take: null, seconds: 0 });
      }
      this.forget(job.id);
      return true;
    }
    if (code === 'bad_audio' || (code === 'voice_failed' && this.failures >= MAX_TRIES)) {
      this.failures = 0;
      void this.written(job, job.parts[0]!, null);
      this.set({ stuck: 'One piece could not be written down.' });
      return true;
    }
    if (status === 401 || status === 403 || code === 'no_voice' || code === 'voice_key' || code === 'daily_limit') {
      if (this.state.mic !== 'off') this.pause();
      this.halted.add(job.id);
      this.set({ stuck: say(error) });
      return true;
    }
    this.failures++;
    if (this.failures > 1) this.set({ stuck: status === 0 ? 'No connection. What you say is kept here, and written down later.' : say(error) });
    this.timer = setTimeout(() => this.run(), Math.min(30_000, 1000 * 2 ** (this.failures - 1)));
    return false;
  }

  /** Tries again now, also what was refused before. */
  again(): void {
    this.halted.clear();
    this.failures = 0;
    this.set({ stuck: null });
    this.run();
  }

  async remove(id: Id): Promise<void> {
    const job = this.state.kept.find((k) => k.id === id);
    if (job) this.forget(id);
    if (!job || this.known.has(id)) {
      try {
        await api.deleteVoice(this.notebook.remote, this.notebook.id, id);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404) && !job) throw error;
      }
    }
    if (this.state.notes) this.keepNotes(this.state.notes.filter((n) => n.id !== id));
  }

  close(): void {
    this.closed = true;
    this.speech = null;
    this.pause();
    if (this.timer) clearTimeout(this.timer);
  }
}

/** Every note there is, newest first. The recording under way is not one yet. */
export function allNotes({ notes, kept, take }: Pick<VoiceState, 'notes' | 'kept' | 'take'>): Note[] {
  const here = kept.filter((k) => k.id !== take).map(({ parts, next: _, ...k }): Note => ({ ...k, waiting: parts.length }));
  const there = (notes ?? []).filter((n) => !kept.some((k) => k.id === n.id)).map((n): Note => ({ ...n, waiting: 0 }));
  return [...here, ...there].sort((a, b) => b.createdAt - a.createdAt);
}

const voices = new Map<Id, Voice>();

export function voiceOf(notebook: Notebook): Voice {
  let voice = voices.get(notebook.id);
  if (!voice) {
    voice = new Voice(notebook);
    voices.set(notebook.id, voice);
  }
  // Opening a notebook again makes a new object for it.
  voice.notebook = notebook;
  return voice;
}

/** Ends the recording in a notebook that is being closed. The rest is sent in the background. */
export async function leaveVoice(notebook: Id): Promise<boolean> {
  return Boolean(await voices.get(notebook)?.finish());
}

/** The connection may be back, so nothing waits any longer. */
export const wakeVoices = (): void => voices.forEach((voice) => void voice.askAgain());

/** Notebooks with speech on this device that has not been written down yet. */
export async function unwritten(): Promise<Id[]> {
  const out: Id[] = [];
  for (const key of await keys('nb/')) {
    const [, id, part, more] = key.split('/');
    if (part === 'voice' && !more && (await load<Kept[]>(key))?.length) out.push(id!);
  }
  return out;
}

onSession((event) => {
  if (event !== 'out') return;
  for (const voice of voices.values()) voice.close();
  voices.clear();
});
