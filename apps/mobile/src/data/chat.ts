import { newId, type Attachment, type ChatEvent, type ChatMessage, type ChatMode, type Id } from '@frog/core';
import { createStore } from 'zustand/vanilla';
import type { PickedFile } from '@/lib/attachments';
import { localTime } from '@/lib/clock';
import { load, save } from '@/lib/kv';
import { api, ApiError, askPip, chatAbout, type Question, type Remote } from './api';
import type { Notebook } from './notebook';
import type { PlanBook } from './planBook';
import { sendPlans } from './planner';
import { onSession } from './session';

export const MAX_FILES = 5;

/** An answer that is on its way. */
export interface Pending {
  question: Question;
  text: string;
  doing: 'reading' | 'searching' | 'drawing' | 'planning';
  /** What Pip is searching for. */
  detail: string;
}

export interface ChatState {
  /** Null until they have been loaded. */
  messages: ChatMessage[] | null;
  /** Why there are no messages to show. */
  problem: string | null;
  pending: Pending | null;
  /** A question that got no answer, and why. */
  failed: { question: Question; message: string } | null;

  // What is being written. It is still here after the panel was closed.
  text: string;
  mode: ChatMode;
  /** Ask about the whole notebook instead of the open page. */
  whole: boolean;
  files: (Attachment & { ready: boolean })[];
}

/** What somebody talks about with Pip: one notebook, or the planner. */
export interface Subject {
  /** Where this device keeps the conversation. */
  key: string;
  /** The same on the server, see `chatAbout`. */
  at: string;
  remote: Remote;
  /** Sends what Pip should know about. */
  sync: () => Promise<unknown>;
}

/** A conversation with Pip. It goes on while the panel is closed. */
export class Chat {
  readonly store = createStore<ChatState>(() => ({ messages: null, problem: null, pending: null, failed: null, text: '', mode: 'ask', whole: false, files: [] }));
  private stop: AbortController | null = null;
  /** Counts questions, so a list that was asked for earlier does not hide a newer answer. */
  private turn = 0;
  private asked: ChatMessage | null = null;

  constructor(public about: Subject) {}

  get state(): ChatState {
    return this.store.getState();
  }
  set(change: Partial<Pick<ChatState, 'text' | 'mode' | 'whole'>>): void {
    this.store.setState(change);
  }

  private keep(messages: ChatMessage[]): void {
    this.store.setState({ messages, problem: null });
    void save({ [this.about.key]: messages });
  }

  async refresh(): Promise<void> {
    if (!this.state.messages) {
      const known = await load<ChatMessage[]>(this.about.key);
      if (known && !this.state.messages) this.store.setState({ messages: known });
    }
    if (this.state.pending) return;
    const { turn } = this;
    try {
      const messages = await api.chat(this.about.remote, this.about.at);
      if (turn === this.turn) this.keep(messages);
    } catch (error) {
      if (this.state.messages || turn !== this.turn) return;
      // A new notebook may not have reached the server.
      if (error instanceof ApiError && error.status === 404) this.store.setState({ messages: [] });
      else this.store.setState({ problem: error instanceof ApiError ? error.message : 'Something went wrong. Try again.' });
    }
  }

  /** Asks what has been written, or `text`. */
  ask(pageId: Id | null, text = this.state.text): void {
    const { pending, mode, whole, files } = this.state;
    if (pending || !text.trim() || files.some((f) => !f.ready)) return;
    this.store.setState({ text: '', files: [] });
    void this.send({ text: text.trim(), mode, pageId: whole ? null : pageId, attachments: files.map(({ id, name, kind }) => ({ id, name, kind })) });
  }

  again(): void {
    const { failed, pending } = this.state;
    if (failed && !pending) void this.send(failed.question);
  }

  private async send(question: Question): Promise<void> {
    const stop = new AbortController();
    this.stop = stop;
    this.turn++;
    this.asked = null;
    this.store.setState({ pending: { question, text: '', doing: 'reading', detail: '' }, failed: null });
    try {
      // Pip reads pages and plans on the server, so everything has to be there first.
      await this.about.sync();
      if (!stop.signal.aborted) await askPip(this.about.remote, this.about.at, { ...question, now: localTime() }, (event) => stop === this.stop && this.take(event), stop.signal);
    } catch (error) {
      if (stop !== this.stop) return;
      if (!(error instanceof ApiError)) console.error(error);
      this.store.setState({ pending: null, failed: { question, message: error instanceof ApiError ? error.message : 'Something went wrong. Try again.' } });
    }
  }

  private take(event: ChatEvent): void {
    const { pending, messages } = this.state;
    if (!pending) return;
    switch (event.type) {
      case 'question':
        this.asked = event.message;
        return;
      case 'status':
        this.store.setState({ pending: { ...pending, doing: event.status, detail: event.detail ?? '' } });
        return;
      case 'text':
        // Pip has found it and is telling about it now. A drawing goes on while the words come in.
        this.store.setState({ pending: { ...pending, text: pending.text + event.text, doing: pending.doing === 'searching' ? 'reading' : pending.doing } });
        return;
      case 'restart':
        this.store.setState({ pending: { ...pending, text: '' } });
        return;
      case 'answer':
        this.store.setState({ pending: null });
        this.keep([...(messages ?? []), ...(this.asked ? [this.asked] : []), event.message]);
        return;
      case 'error':
        this.store.setState({ pending: null, failed: { question: pending.question, message: event.message } });
    }
  }

  /** Stops the answer and gives the question back. */
  cancel(): void {
    const { pending, text, files } = this.state;
    const stop = this.stop;
    this.stop = null;
    stop?.abort();
    if (!pending) return;
    const { question } = pending;
    this.store.setState({ pending: null, ...(text || files.length ? null : { text: question.text, files: question.attachments.map((a) => ({ ...a, ready: true })) }) });
  }

  /** Forgets the question that failed. */
  dismiss(): void {
    this.store.setState({ failed: null });
  }

  async clear(): Promise<void> {
    await api.clearChat(this.about.remote, this.about.at);
    this.turn++;
    this.store.setState({ failed: null });
    this.keep([]);
  }

  /** Sends files ahead of the question about them. Fails when one of them did not arrive. */
  async attach(files: PickedFile[]): Promise<void> {
    const room = MAX_FILES - this.state.files.length;
    await this.about.sync();
    const sent = await Promise.allSettled(
      files.slice(0, room).map(async (f) => {
        const id = newId();
        this.store.setState((s) => ({ files: [...s.files, { id, name: f.name.slice(0, 200), kind: f.type === 'application/pdf' ? 'pdf' : 'image', ready: false }] }));
        try {
          await api.attach(this.about.remote, this.about.at, id, f.data, f.type);
          this.store.setState((s) => ({ files: s.files.map((a) => (a.id === id ? { ...a, ready: true } : a)) }));
        } catch (error) {
          this.detach(id);
          throw error;
        }
      }),
    );
    for (const s of sent) if (s.status === 'rejected') throw s.reason;
    if (files.length > room) throw new ApiError(`Pip can read ${MAX_FILES} files at a time.`, 400, 'too_many');
  }

  detach(id: Id): void {
    this.store.setState((s) => ({ files: s.files.filter((f) => f.id !== id) }));
  }

  /** Whether it is on a page or in the planner by now, which may not be drawn yet. */
  taken(message: Id, what: 'added' | 'planned'): boolean {
    return this.state.messages?.find((m) => m.id === message)?.[what] ?? false;
  }

  /** Remembers that a draft was put on a page, or a plan in the planner. */
  markTaken(message: Id, what: 'added' | 'planned', taken = true): void {
    const { messages } = this.state;
    if (messages) this.keep(messages.map((m) => (m.id === message ? { ...m, [what]: taken } : m)));
    // Only helps Pip to know. The page and the plans are stored on their own.
    if (taken) void api.markTaken(this.about.remote, this.about.at, message, what).catch(() => {});
  }

  close(): void {
    this.stop?.abort();
    this.stop = null;
    // A list that is still on its way is not stored anymore.
    this.turn++;
  }
}

const chats = new Map<string, Chat>();

function chatWith(about: Subject): Chat {
  let chat = chats.get(about.key);
  if (!chat) {
    chat = new Chat(about);
    chats.set(about.key, chat);
  }
  // Opening a notebook again makes a new object for it.
  chat.about = about;
  return chat;
}

export const chatOf = (notebook: Notebook): Chat =>
  chatWith({
    key: `nb/${notebook.id}/chat`,
    at: chatAbout(notebook.id),
    remote: notebook.remote,
    sync: () => Promise.all([notebook.unsent ? notebook.sync() : null, sendPlans()]),
  });

/** The conversation about somebody's plans. */
export const planChat = (book: PlanBook): Chat => chatWith({ key: `${book.key}chat`, at: chatAbout(null), remote: book.remote, sync: sendPlans });

onSession((event) => {
  if (event !== 'out') return;
  for (const chat of chats.values()) chat.close();
  chats.clear();
});
