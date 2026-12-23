import type {
  Account,
  Changes,
  ChatEvent,
  ChatMessage,
  ChatMode,
  Attachment,
  Id,
  LinkAccess,
  LocalTime,
  Me,
  NewNotebook,
  Notification,
  NotebookSummary,
  Op,
  PlanChanges,
  PlanOp,
  Schedule,
  ScheduleInput,
  SearchHit,
  ServerConfig,
  Sharing,
  VoiceLine,
  VoiceNote,
} from '@frog/core';

/** Where a notebook lives, and what proves that we may open it. */
export interface Remote {
  base: string;
  token: string | null;
  /** Key from a share link. */
  link?: string | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    /** 0 when no answer came back. */
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
  get offline(): boolean {
    return this.status === 0 || this.status === 502 || this.status === 504;
  }
}

interface Options {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  type?: string;
  timeout?: number;
  signal?: AbortSignal;
  /** The app asks again by itself when this fails. */
  again?: boolean;
  stream?: boolean;
  /** The tab is being closed. A browser still sends this, up to 64 KB, but nobody hears the answer. */
  last?: boolean;
}

let onSignedOut: ((remote: Remote) => void) | null = null;
/** Called when a server no longer accepts our token. */
export function whenSignedOut(run: (remote: Remote) => void): void {
  onSignedOut = run;
}

const repeated = new Set<() => void>();
/** Gives up on everything that the app asks again by itself. After the network was gone, an answer may never come. */
export function hangUp(): void {
  for (const stop of repeated) stop();
}

export function headersFor(remote: Remote): Record<string, string> {
  return {
    ...(remote.token ? { Authorization: `Bearer ${remote.token}` } : {}),
    ...(remote.link ? { 'X-Notebook-Link': remote.link } : {}),
  };
}

async function call<T>(remote: Remote, path: string, o: Options, read: (res: Response, signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = new AbortController();
  const stop = () => abort.abort();
  if (o.signal?.aborted) stop();
  o.signal?.addEventListener('abort', stop);
  if (o.again) repeated.add(stop);
  const timer = setTimeout(stop, o.timeout ?? 20_000);
  let res: Response | null = null;
  try {
    res = await fetch(`${remote.base}/api${path}`, {
      method: o.method ?? (o.json !== undefined ? 'POST' : 'GET'),
      headers: {
        ...headersFor(remote),
        ...(o.json !== undefined ? { 'Content-Type': 'application/json' } : o.type ? { 'Content-Type': o.type } : {}),
      },
      body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
      signal: abort.signal,
      keepalive: o.last,
    });
    if (res.ok) {
      // A streamed answer may take minutes, so only its start is timed.
      if (o.stream) clearTimeout(timer);
      return await read(res, abort.signal);
    }
    const body = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string } };
    if (res.status === 401) onSignedOut?.(remote);
    throw new ApiError(body.error?.message ?? 'Something went wrong. Try again.', res.status, body.error?.code ?? 'failed');
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (o.signal?.aborted) throw new ApiError('Cancelled.', 0, 'cancelled');
    throw new ApiError(res && o.stream ? 'The connection was lost before Pip finished.' : 'You seem to be offline.', 0, 'offline');
  } finally {
    clearTimeout(timer);
    repeated.delete(stop);
    o.signal?.removeEventListener('abort', stop);
  }
}

const json = <T>(remote: Remote, path: string, o: Options = {}): Promise<T> => call(remote, path, o, (res) => res.json() as Promise<T>);
const nb = (id: Id) => `/notebooks/${encodeURIComponent(id)}`;

/** Where a conversation with Pip is: about a notebook, or about the planner. */
export const chatAbout = (notebook: Id | null): string => (notebook ? nb(notebook) : '/plan');

export const api = {
  config: (r: Remote) => json<ServerConfig>(r, '/config', { timeout: 10_000 }),
  me: (r: Remote) => json<Me>(r, '/me'),
  updateMe: (r: Remote, name: string) => json<{ user: Account }>(r, '/me', { method: 'PATCH', json: { name } }),
  deleteMe: (r: Remote, email: string) => json(r, '/me', { method: 'DELETE', json: { email } }),
  registerPush: (r: Remote, token: string) => json(r, '/me/push', { json: { token } }),

  sendCode: (r: Remote, email: string) => json<{ sent: boolean; devCode?: string }>(r, '/auth/email', { json: { email } }),
  verifyCode: (r: Remote, email: string, code: string, device: string) => json<{ token: string; user: Account; isNew: boolean }>(r, '/auth/email/verify', { json: { email, code, device } }),
  finishGoogle: (r: Remote, code: string, verifier: string) => json<{ token: string; user: Account }>(r, '/auth/google/finish', { json: { code, verifier } }),
  signOut: (r: Remote) => json(r, '/auth/signout', { method: 'POST' }),

  shelf: async (r: Remote) => (await json<{ notebooks: NotebookSummary[] }>(r, '/notebooks', { again: true })).notebooks,
  create: async (r: Remote, input: NewNotebook, last = false) => (await json<{ notebook: NotebookSummary }>(r, '/notebooks', { json: input, last, again: !last })).notebook,
  search: async (r: Remote, q: string, signal?: AbortSignal) => (await json<{ results: SearchHit[] }>(r, `/search?q=${encodeURIComponent(q)}`, { signal })).results,
  sync: (r: Remote, id: Id, ops: Op[], since: number, last = false) => json<Changes>(r, `${nb(id)}/sync`, { json: { ops, since }, timeout: 60_000, last, again: !last }),
  changes: (r: Remote, id: Id, since: number) => json<Changes>(r, `${nb(id)}/changes?since=${since}`, { timeout: 60_000, again: true }),
  duplicate: async (r: Remote, id: Id) => (await json<{ notebook: NotebookSummary }>(r, `${nb(id)}/duplicate`, { method: 'POST' })).notebook,
  favorite: (r: Remote, id: Id, on: boolean) => json(r, `${nb(id)}/favorite`, { method: 'PUT', json: { on } }),
  trash: (r: Remote, id: Id, on: boolean) => json(r, `${nb(id)}/trash`, { method: 'PUT', json: { on } }),
  deleteForever: (r: Remote, id: Id) => json(r, nb(id), { method: 'DELETE' }),
  upload: (r: Remote, id: Id, file: Id, body: BodyInit, type: string) => json(r, `${nb(id)}/files/${file}`, { method: 'PUT', body, type, timeout: 120_000, again: true }),

  sharing: (r: Remote, id: Id) => json<Sharing>(r, `${nb(id)}/sharing`),
  invite: (r: Remote, id: Id, email: string, role: 'editor' | 'viewer') => json<Sharing & { emailed: boolean }>(r, `${nb(id)}/people`, { method: 'PUT', json: { email, role } }),
  removePerson: (r: Remote, id: Id, email: string) => json(r, `${nb(id)}/people/${encodeURIComponent(email)}`, { method: 'DELETE' }),
  setLink: async (r: Remote, id: Id, access: LinkAccess, renew = false) => (await json<{ link: Sharing['link'] }>(r, `${nb(id)}/link`, { method: 'PUT', json: { access, renew } })).link,
  openLink: async (r: Remote, token: string) => (await json<{ notebook: NotebookSummary }>(r, `/links/${encodeURIComponent(token)}`)).notebook,
  joinLink: async (r: Remote, token: string) => (await json<{ notebook: NotebookSummary }>(r, `/links/${encodeURIComponent(token)}/join`, { method: 'POST' })).notebook,

  chat: async (r: Remote, at: string) => (await json<{ messages: ChatMessage[] }>(r, `${at}/chat`)).messages,
  clearChat: (r: Remote, at: string) => json(r, `${at}/chat`, { method: 'DELETE' }),
  /** Tells Pip that a draft was put on a page, or a plan in the planner. */
  markTaken: (r: Remote, at: string, message: Id, what: 'added' | 'planned') => json(r, `${at}/chat/${message}/${what}`, { method: 'POST' }),
  attach: (r: Remote, at: string, file: Id, body: BodyInit, type: string) => json(r, `${at}/files/${file}`, { method: 'PUT', body, type, timeout: 120_000 }),

  planChanges: (r: Remote, since: number) => json<PlanChanges>(r, `/plan/changes?since=${since}`, { timeout: 60_000, again: true }),
  syncPlan: (r: Remote, ops: PlanOp[], since: number, last = false) => json<PlanChanges>(r, '/plan/sync', { json: { ops, since }, timeout: 60_000, last, again: !last }),

  voiceNotes: async (r: Remote, id: Id) => (await json<{ notes: VoiceNote[] }>(r, `${nb(id)}/voice`)).notes,
  startVoice: (r: Remote, id: Id, note: { id: Id; pageId: Id; language: string }) => json<{ note: VoiceNote }>(r, `${nb(id)}/voice`, { json: note, again: true }),
  sendVoice: async (r: Remote, id: Id, note: Id, part: { n: number; at: number; language: string }, wav: BodyInit) =>
    (await json<{ line: VoiceLine | null }>(r, `${nb(id)}/voice/${note}/parts/${part.n}?at=${part.at.toFixed(2)}&language=${part.language}`, { method: 'PUT', body: wav, type: 'audio/wav', timeout: 90_000, again: true })).line,
  finishVoice: async (r: Remote, id: Id, note: Id, seconds: number) => (await json<{ note: VoiceNote }>(r, `${nb(id)}/voice/${note}/finish`, { json: { seconds }, again: true })).note,
  deleteVoice: (r: Remote, id: Id, note: Id) => json(r, `${nb(id)}/voice/${note}`, { method: 'DELETE' }),

  schedules: async (r: Remote) => (await json<{ schedules: Schedule[] }>(r, '/schedules')).schedules,
  addSchedule: async (r: Remote, id: Id, input: ScheduleInput) => (await json<{ schedule: Schedule }>(r, `${nb(id)}/schedules`, { json: input })).schedule,
  updateSchedule: async (r: Remote, id: Id, input: ScheduleInput) => (await json<{ schedule: Schedule }>(r, `/schedules/${id}`, { method: 'PUT', json: input })).schedule,
  enableSchedule: async (r: Remote, id: Id, on: boolean) => (await json<{ schedule: Schedule }>(r, `/schedules/${id}/enabled`, { method: 'PUT', json: { on } })).schedule,
  runSchedule: (r: Remote, id: Id) => json(r, `/schedules/${id}/run`, { method: 'POST' }),
  deleteSchedule: (r: Remote, id: Id) => json(r, `/schedules/${id}`, { method: 'DELETE' }),

  notifications: async (r: Remote) => (await json<{ notifications: Notification[] }>(r, '/notifications')).notifications,
  readNotifications: (r: Remote) => json(r, '/notifications/read', { method: 'POST' }),
};

export const exportPath = (id: Id, query: { format: string; pages: string; paper: boolean }): string =>
  `/api${nb(id)}/export?format=${query.format}&pages=${encodeURIComponent(query.pages)}&paper=${query.paper ? 1 : 0}`;

export const fileUrl = (remote: Pick<Remote, 'base'>, id: Id): string => `${remote.base}/files/${id}`;

export interface Question {
  text: string;
  mode: ChatMode;
  pageId: Id | null;
  attachments: Attachment[];
}

/** Asks Pip and calls `onEvent` for every line of the streamed answer. */
export function askPip(remote: Remote, at: string, question: Question & { now: LocalTime }, onEvent: (event: ChatEvent) => void, signal: AbortSignal): Promise<void> {
  return call(remote, `${at}/chat`, { json: question, signal, stream: true, timeout: 60_000 }, async (res) => {
    const reader = res.body?.getReader();
    if (!reader) throw new ApiError('No answer came back.', 0, 'offline');
    const decoder = new TextDecoder();
    let rest = '';
    let finished = false;
    const take = (line: string) => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as ChatEvent;
      if (event.type === 'answer' || event.type === 'error') finished = true;
      onEvent(event);
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += decoder.decode(value, { stream: true });
      const lines = rest.split('\n');
      rest = lines.pop() ?? '';
      lines.forEach(take);
    }
    take(rest + decoder.decode());
    if (!finished) throw new ApiError('The connection was lost before Pip finished.', 0, 'offline');
  });
}
