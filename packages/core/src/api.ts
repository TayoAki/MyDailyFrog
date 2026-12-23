import type { Draft } from './draft';
import type { Day, PlanDraft } from './plan';
import type { Timing } from './time';
import type { Id, LinkAccess, NotebookSummary, Page, PageElement, Role } from './types';

/** What the server and the app send each other, apart from notebook edits. */

export interface Account {
  id: Id;
  name: string;
  email: string;
}

export interface Usage {
  notebooks: number;
  storageBytes: number;
  storageLimit: number;
  messagesToday: number;
  messagesPerDay: number;
  voiceMinutesToday: number;
  voiceMinutesPerDay: number;
}

export interface Me {
  user: Account;
  plan: string;
  usage: Usage;
}

export interface ServerConfig {
  name: string;
  version: string;
  google: boolean;
  email: boolean;
  pip: boolean;
  voice: boolean;
}

export interface NewNotebook {
  id: Id;
  title: string;
  cover: NotebookSummary['cover'];
  content: { page: Page; elements: PageElement[] }[];
}

export interface SharedPerson {
  email: string;
  name: string | null;
  role: Role;
}

export interface Sharing {
  role: Role;
  owner: { name: string; email: string | null };
  people: SharedPerson[];
  link: { access: LinkAccess; token: string | null };
}

export interface SearchHit {
  notebookId: Id;
  pageId: Id;
  title: string;
  excerpt: string;
}

export interface Attachment {
  id: Id;
  name: string;
  kind: 'pdf' | 'image';
}

export interface Source {
  title: string;
  /** The name of the site, such as "OpenStax". */
  site: string;
  url: string;
}

export type ChatMode = 'ask' | 'research';

export interface ChatMessage {
  id: Id;
  role: 'user' | 'pip';
  mode: ChatMode;
  text: string;
  /** The page that was open, or null when Pip was asked about the whole notebook. */
  pageId: Id | null;
  attachments: Attachment[];
  draft: Draft | null;
  /** The draft has been put on a page. */
  added: boolean;
  /** Something for the planner. */
  plan: PlanDraft | null;
  /** The plan has been put in the planner. */
  planned: boolean;
  sources: Source[];
  createdAt: number;
}

/** What the clock and the calendar of somebody show. Pip needs it to know what "tomorrow" is. */
export interface LocalTime {
  day: Day;
  /** Minutes after midnight. */
  minute: number;
  timezone: string;
}

/** One line of a streamed answer. */
export type ChatEvent =
  | { type: 'question'; message: ChatMessage }
  | { type: 'status'; status: 'reading' | 'searching' | 'drawing' | 'planning'; detail?: string }
  | { type: 'text'; text: string }
  /** Pip is starting this answer again. Forget the text so far. */
  | { type: 'restart' }
  | { type: 'answer'; message: ChatMessage }
  | { type: 'error'; code: string; message: string };

export interface VoiceLine {
  /** Seconds from the start of the recording. */
  at: number;
  text: string;
}

export interface VoiceNote {
  id: Id;
  pageId: Id;
  /** Two-letter code, or "auto". */
  language: string;
  seconds: number;
  lines: VoiceLine[];
  finished: boolean;
  createdAt: number;
}

export interface Schedule {
  id: Id;
  notebookId: Id;
  task: string;
  timing: Timing;
  /** Each run starts a new page, or adds to the page with this id. */
  pageId: Id | null;
  notify: boolean;
  enabled: boolean;
  nextRunAt: number | null;
  lastRunAt: number | null;
  lastError: string | null;
}

export type ScheduleInput = Pick<Schedule, 'task' | 'timing' | 'pageId' | 'notify'>;

export interface Notification {
  id: Id;
  title: string;
  body: string;
  notebookId: Id | null;
  pageId: Id | null;
  createdAt: number;
  read: boolean;
}

export type ExportFormat = 'pdf' | 'png' | 'zip';

export type LiveEvent =
  /** Something in this notebook changed. Pull everything after your own revision. */
  | { type: 'notebook'; id: Id; rev: number }
  /** The caller's list of notebooks changed. */
  | { type: 'shelf' }
  /** The caller's planner changed. */
  | { type: 'plan'; rev: number }
  | { type: 'notification'; id: Id; title: string; body: string; notebookId: Id | null; pageId: Id | null }
  /** What the caller may do in an open notebook can be different now. Ask again, although the revision is the same. */
  | { type: 'access'; id: Id }
  /** Access to a notebook ended while it was open. */
  | { type: 'closed'; id: Id };

export const LANGUAGES: { code: string; name: string }[] = [
  { code: 'auto', name: 'Auto-detect' },
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'nl', name: 'Dutch' },
  { code: 'sv', name: 'Swedish' },
  { code: 'pl', name: 'Polish' },
  { code: 'bg', name: 'Bulgarian' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'tr', name: 'Turkish' },
  { code: 'ar', name: 'Arabic' },
  { code: 'hi', name: 'Hindi' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'vi', name: 'Vietnamese' },
  { code: 'id', name: 'Indonesian' },
];
