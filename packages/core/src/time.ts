const DAY = 86_400_000;

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Just now", "12m ago", "2h ago", "Yesterday", "Mon", "Dec 12", "Dec 12, 2024". */
export function timeAgo(then: number, now = Date.now()): string {
  const gap = now - then;
  if (gap < 60_000) return 'Just now';
  if (gap < 3_600_000) return `${Math.floor(gap / 60_000)}m ago`;
  const days = Math.round((startOfDay(now) - startOfDay(then)) / DAY);
  if (days <= 0) return `${Math.floor(gap / 3_600_000)}h ago`;
  if (days === 1) return 'Yesterday';
  const d = new Date(then);
  if (days < 7) return DAY_NAMES[d.getDay()]!;
  const date = `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === new Date(now).getFullYear() ? date : `${date}, ${d.getFullYear()}`;
}

/** "Today at 9:00 AM", "Tomorrow at 9:00 AM", "Mon, Dec 28 at 9:00 AM", on the clock of this device. */
export function whenLabel(at: number, now = Date.now()): string {
  const d = new Date(at);
  const days = Math.round((startOfDay(at) - startOfDay(now)) / DAY);
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : `${DAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
  return `${day} at ${clockLabel(d.getHours() * 60 + d.getMinutes())}`;
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** 134 → "02:14". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export type Repeat = 'once' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface Timing {
  repeat: Repeat;
  /** 0 is Sunday. Used by weekly schedules. */
  weekday: number;
  /** 1 to 31. Used by monthly schedules. Short months use their last day. */
  monthday: number;
  /** Minutes after midnight. */
  minute: number;
  /** IANA name, such as "America/New_York". */
  timezone: string;
  /** "2026-12-24". Used by one-time schedules. */
  date?: string;
}

export function clockLabel(minute: number): string {
  const h = Math.floor(minute / 60);
  return `${((h + 11) % 12) + 1}:${String(minute % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function zoneLabel(timezone: string): string {
  return (timezone.split('/').pop() ?? timezone).replace(/_/g, ' ');
}

export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

export function repeatLabel(t: Pick<Timing, 'repeat' | 'weekday' | 'monthday' | 'date'>): string {
  switch (t.repeat) {
    case 'once': {
      const [y, m, d] = (t.date ?? '').split('-').map(Number);
      return y && m && d ? `Once on ${MONTH_NAMES[m - 1]} ${d}` : 'Once';
    }
    case 'daily':
      return 'Every day';
    case 'weekdays':
      return 'Every weekday';
    case 'weekly':
      return `Every ${LONG_DAYS[t.weekday] ?? 'Monday'}`;
    case 'monthly':
      return `Every month on the ${ordinal(t.monthday)}`;
  }
}

export function timingLabel(t: Timing): string {
  return `${repeatLabel(t)} · ${clockLabel(t.minute)} · ${zoneLabel(t.timezone)}`;
}

export function isTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function partsIn(ms: number, timezone: string): { y: number; m: number; d: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(ms);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get('year'), m: get('month'), d: get('day'), minute: get('hour') * 60 + get('minute') };
}

/** The instant when a wall clock in `timezone` shows this date and time. */
function instant(y: number, m: number, d: number, minute: number, timezone: string): number {
  const wall = Date.UTC(y, m - 1, d, 0, minute);
  let guess = wall;
  // Two passes settle the offset, also next to a daylight saving change.
  for (let i = 0; i < 2; i++) {
    const p = partsIn(guess, timezone);
    guess += wall - Date.UTC(p.y, p.m - 1, p.d, 0, p.minute);
  }
  return guess;
}

/** The first run after `after`, or null when a one-time schedule has passed. */
export function nextRun(t: Timing, after = Date.now()): number | null {
  if (t.repeat === 'once') {
    const [y, m, d] = (t.date ?? '').split('-').map(Number);
    if (!y || !m || !d) return null;
    const at = instant(y, m, d, t.minute, t.timezone);
    return at > after ? at : null;
  }
  const today = partsIn(after, t.timezone);
  for (let i = 0; i <= 62; i++) {
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + i));
    const weekday = day.getUTCDay();
    if (t.repeat === 'weekly' && weekday !== t.weekday) continue;
    if (t.repeat === 'weekdays' && (weekday === 0 || weekday === 6)) continue;
    if (t.repeat === 'monthly') {
      const last = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
      if (day.getUTCDate() !== Math.min(t.monthday, last)) continue;
    }
    const at = instant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), t.minute, t.timezone);
    if (at > after) return at;
  }
  return null;
}
