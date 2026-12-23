import { addDays, addMonths, daysBetween, isDay, nextDay, weekdayOf, weekStart, type Day, type PlanRepeat, type PlanWords } from './plan';

/** Marks a place where words were taken out. */
const CUT = '\u0001';
const pad = (n: number): string => String(n).padStart(2, '0');

const WEEKDAYS: Record<string, number> = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tues: 2, tue: 2, wednesday: 3, wed: 3, thursday: 4, thurs: 4, thur: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
const LONG = 'sunday|monday|tuesday|wednesday|thursday|friday|saturday';
const SHORT = 'sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat';
const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';
const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, other: 2, second: 2, third: 3 };
const COUNT = `\\d{1,3}|an?|${Object.keys(NUMBERS).filter((w) => w.length > 2 && !['other', 'second', 'third'].includes(w)).join('|')}`;
const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?\\s?(am|pm|a\\.m\\.?|p\\.m\\.?)?';
const PART = 'morning|afternoon|evening|night';
/** When a part of the day starts, if nobody says more. */
const PARTS: Record<string, number> = { morning: 9 * 60, afternoon: 14 * 60, evening: 19 * 60, night: 20 * 60 };
/** "Dinner at 7" is not at 7 in the morning. */
const EVENING = /\b(?:dinner|supper|drinks|party|movie|concert|bedtime)\b/i;
const MORNING = /\b(?:breakfast|sunrise|wake up)\b/i;

const count = (word: string): number => NUMBERS[word.toLowerCase()] ?? Number(word);
const monthOf = (word: string): number => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(word.slice(0, 3).toLowerCase()) + 1;

export interface PlanNow {
  /** The day it is. */
  today: Day;
  /** Minutes after midnight. */
  minute: number;
  /** The day somebody is looking at, where new things land. */
  day?: Day | null;
}

/** Reads one kind of phrase after the other and takes each out of the text. */
class Reader {
  constructor(
    public rest: string,
    private now: PlanNow,
  ) {}

  /** Takes out the first place where `pattern` stands as words of its own. */
  take(pattern: string, fits: (found: string[], before: string, after: string) => boolean = () => true): string[] | null {
    const search = new RegExp(`(^|[\\s,;(${CUT}])(?:${pattern})(?=$|[\\s,;!?)${CUT}]|\\.(?!\\d))`, 'gi');
    for (let found = search.exec(this.rest); found; found = search.exec(this.rest)) {
      const from = found.index + found[1]!.length;
      const to = found.index + found[0].length;
      const groups = found.slice(2).map((g) => g ?? '');
      if (fits(groups, this.rest.slice(0, from), this.rest.slice(to))) {
        this.rest = this.rest.slice(0, from) + CUT + this.rest.slice(to);
        return groups;
      }
      // The next place can begin inside this one.
      search.lastIndex = from + 1;
    }
    return null;
  }

  /** A calendar day. `lead` is what has to stand before it, or nothing. */
  date(lead = '(?:(?:on|by|due|for|starting|from)\\s+)?', certain = false): Day | null | undefined {
    const { today } = this.now;
    const at = (year: number, month: number, day: number): Day | undefined => {
      const text = `${year}-${pad(month)}-${pad(day)}`;
      return isDay(text) ? text : undefined;
    };
    /** The next time the calendar shows this day, unless a year was given. */
    const next = (month: number, day: number, year?: string): Day | undefined => {
      if (year) return at(Number(year.length === 2 ? `20${year}` : year), month, day);
      const now = Number(today.slice(0, 4));
      for (let y = now; y < now + 9; y++) {
        const found = at(y, month, day);
        if (found && found >= today) return found;
      }
      return undefined;
    };
    const valid = (month: number, day: number, year?: string) => next(month, day, year) !== undefined;
    let m: string[] | null;

    if (this.take(`${lead}(?:the\\s+)?day after tomorrow`)) return addDays(today, 2);
    if ((m = this.take(`${lead}(today|tomorrow|tmrw|tmr)`))) return m[0]!.toLowerCase() === 'today' ? today : addDays(today, 1);
    if ((m = this.take(`${lead}(\\d{4}-\\d{2}-\\d{2})`, ([day]) => isDay(day)))) return m[0]!;
    if ((m = this.take(`${lead}(${MONTHS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?`, ([month, day, year]) => valid(monthOf(month!), Number(day), year)))) {
      return next(monthOf(m[0]!), Number(m[1]), m[2])!;
    }
    if ((m = this.take(`${lead}(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s+(?:of\\s+)?(${MONTHS})\\.?(?:,?\\s+(20\\d\\d))?`, ([day, month, year]) => valid(monthOf(month!), Number(day), year)))) {
      return next(monthOf(m[1]!), Number(m[0]), m[2])!;
    }
    // "3/4" can be a fraction or a chapter. It is a day with a year, or with a word before it.
    const slashed = (a: string, b: string): [number, number] => (Number(a) > 12 ? [Number(b), Number(a)] : [Number(a), Number(b)]);
    const numbers = '(\\d{1,2})/(\\d{1,2})';
    if ((m = this.take(`${lead}${numbers}/(20\\d\\d|\\d\\d)`, ([a, b, year]) => valid(...slashed(a!, b!), year)) ?? this.take(`(?:on|by|due|until|till|through)\\s+${numbers}`, ([a, b]) => valid(...slashed(a!, b!))))) {
      return next(...slashed(m[0]!, m[1]!), m[2])!;
    }
    if ((m = this.take(`${lead}(\\d{1,2})\\.\\s?(\\d{1,2})\\.(20\\d\\d)?`, ([day, month, year]) => valid(Number(month), Number(day), year)))) return next(Number(m[1]), Number(m[0]), m[2])!;
    if ((m = this.take(`(?:${certain ? lead : ''}on|by|until|till|through)\\s+the\\s+(\\d{1,2})(?:st|nd|rd|th)`, ([day]) => Number(day) >= 1 && Number(day) <= 31))) {
      for (let i = 0; i < 366; i++) if (Number(addDays(today, i).slice(8)) === Number(m[0])) return addDays(today, i);
    }
    if ((m = this.take(`in\\s+(${COUNT})\\s+(day|week|month|year)s?`))) {
      const n = count(m[0]!);
      const unit = m[1]!.toLowerCase();
      return unit === 'day' ? addDays(today, n) : unit === 'week' ? addDays(today, n * 7) : addMonths(today, unit === 'month' ? n : n * 12);
    }
    if (this.take(`${lead}next\\s+week`)) return addDays(weekStart(today, 1), 7);
    if (this.take(`${lead}next\\s+month`)) return `${addMonths(today, 1).slice(0, 8)}01`;
    if ((m = this.take(`${lead}(this\\s+|next\\s+|the\\s+)?weekend`))) {
      const saturday = addDays(weekStart(today, 1), 5);
      if (/^next/i.test(m[0]!)) return addDays(saturday, 7);
      return saturday < today ? today : saturday;
    }
    // Weekdays. "Sat" and "sun" are words as well, so short names need a word before them or have to come last.
    const short = (_: string[], before: string, after: string) => !/\b(the|in|my|a)\s*$/i.test(before) && new RegExp(`^\\.?\\s*(?:$|[,${CUT}]|(?:at|from|@)?\\s*\\d)`, 'i').test(after);
    m =
      this.take(`${lead}(next\\s+|this\\s+)?(${LONG})`) ??
      this.take(`(?:on|by|due|until|till|through)\\s+(next\\s+|this\\s+)?(${SHORT})\\.?`) ??
      this.take(`(next\\s+|this\\s+)(${SHORT})\\.?`) ??
      this.take(`${certain ? lead : ''}()(${SHORT})`, short);
    if (m) {
      const weekday = WEEKDAYS[m[1]!.toLowerCase()]!;
      if (/^next/i.test(m[0]!)) return addDays(weekStart(today, 1), 7 + ((weekday + 6) % 7));
      const ahead = (weekday - weekdayOf(today) + 7) % 7;
      return addDays(today, ahead || (/^this/i.test(m[0]!) ? 0 : 7));
    }
    if (this.take('some\\s?day', (_, __, after) => !after.trim())) return null;
    return undefined;
  }

  repeat(): PlanRepeat | null {
    const last = (_: string[], __: string, after: string) => new RegExp(`^[\\s,.]*(?:$|[${CUT}]|(?:at\\s+)?\\d)`, 'i').test(after);
    const every = (unit: PlanRepeat['every'], gap = 1, days: number[] = []): PlanRepeat => ({ every: unit, gap, days, until: null });
    let m: string[] | null;
    if (this.take('(?:on\\s+)?every\\s+weekday|on\\s+weekdays') ?? this.take('weekdays', last)) return every('week', 1, [1, 2, 3, 4, 5]);
    if (this.take('every\\s+weekend')) return every('week', 1, [6, 0]);
    if (this.take('every\\s?day|each\\s+day') ?? this.take('daily', last)) return every('day');
    if ((m = this.take(`every\\s+(other|second|third|\\d{1,2}|two|three|four)\\s+(day|week|month|year)s?`))) return every(m[1]!.toLowerCase() as PlanRepeat['every'], Math.max(1, count(m[0]!)));
    if ((m = this.take('(?:every|each)\\s+(week|month|year)'))) return every(m[0]!.toLowerCase() as PlanRepeat['every']);
    if ((m = this.take('(weekly|monthly|yearly|annually)', last))) return every(m[0]!.toLowerCase() === 'weekly' ? 'week' : m[0]!.toLowerCase() === 'monthly' ? 'month' : 'year');
    if ((m = this.take('(?:on\\s+)?every\\s+(\\d{1,2})(?:st|nd|rd|th)', ([day]) => Number(day) >= 1 && Number(day) <= 31))) {
      // What is left for the date to find.
      this.rest += ` on the ${m[0]}th`;
      return every('month');
    }
    const name = `(?:${LONG}|${SHORT})s?\\.?`;
    const names = `(${name}(?:(?:\\s*[,/&+]\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)${name})*)`;
    m = this.take(`(?:on\\s+)?(?:every|each)\\s+(other\\s+|second\\s+|2nd\\s+)?${names}`) ?? this.take(`(?:on\\s+)?()((?:${LONG})s(?:(?:\\s*[,/&+]\\s*(?:and\\s+)?|\\s+and\\s+)(?:${LONG})s)*)`) ?? this.take(`()((?:${LONG}|${SHORT})(?:/(?:${LONG}|${SHORT}))+)`);
    if (m) {
      const days = m[1]!.toLowerCase().match(new RegExp(`${LONG}|${SHORT}`, 'g')) ?? [];
      return every('week', m[0] ? 2 : 1, [...new Set(days.map((d) => WEEKDAYS[d]!))]);
    }
    return null;
  }

  /** The words that nobody could make sense of are what is to be done. */
  title(): string {
    return this.rest
      .split(CUT)
      .map((piece, i, all) => {
        let words = piece.trim();
        // "Dinner at" and "and then" lost their other half.
        if (i < all.length - 1) words = words.replace(/(?:^|\s+)(?:on|at|by|due|from|for|until|till|and|of|@)$/i, '');
        if (i > 0) words = words.replace(/^(?:and|,)\s+/i, '');
        return words.replace(/^[\s,;:–—-]+|[\s,;:–—(-]+$/g, '');
      })
      .filter((words) => words && words !== ')')
      .join(' ')
      .replace(/\s+([!?.,;:)])/g, '$1')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,;:.–—-]+/, '')
      .trim();
  }
}

/** Minutes after midnight for what a clock shows. Without "am" or "pm", people mean the hours they are awake. */
function minuteOf(hour: string, minutes: string, half: string, part?: string): number | null {
  let h = Number(hour);
  const m = Number(minutes || 0);
  if (m > 59 || h > 24) return null;
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (/^p/i.test(half) ? 12 : 0);
  } else if (h === 24) h = 0;
  else if (h > 0 && h < 12 && !/^0/.test(hour)) {
    if (part === 'morning') return h * 60 + m;
    if (part ? true : h < 7) h += 12;
  }
  return h * 60 + m;
}

/**
 * Understands "Dentist tomorrow 3pm for 1h" or "Gym every Mon and Wed at 7". It is strict: whatever it is not sure
 * about stays in the title, because words that vanish are worse than a day that has to be picked.
 */
export function readPlan(text: string, now: PlanNow): PlanWords {
  const whole = text.replace(/\s+/g, ' ').trim();
  const words: PlanWords = { title: whole };
  const read = new Reader(whole, now);
  const { today } = now;

  if (read.rest.includes('🐸')) {
    words.frog = true;
    read.rest = read.rest.replace(/🐸/g, CUT);
  }

  // "In 20 minutes" says a day and a time.
  let m = read.take(`in\\s+(${COUNT}|half\\s+an)\\s*(minutes?|mins?|hours?|hrs?|h|m)`);
  if (m) {
    const n = /^half/i.test(m[0]!) ? 0.5 : count(m[0]!);
    const at = now.minute + Math.round(n * (/^h/i.test(m[1]!) ? 60 : 1));
    words.date = addDays(today, Math.floor(at / 1440));
    words.minute = at % 1440;
  }

  // How long. "For 4" can be people and "for 2 days" is something else.
  const unit = '(hours?|hrs?|h|minutes?|mins?|m)';
  if ((m = read.take(`for\\s+(?:about\\s+)?(half\\s+an|an?|\\d+(?:[.,]\\d+)?|one|two|three|four)\\s*${unit}(?:\\s*(?:and\\s+)?(\\d{1,2}|a\\s+half)\\s*(?:minutes?|mins?|m)?)?`) ?? read.take('(\\d{1,2}(?:[.,]\\d)?)(h)(\\d{1,2})?m?') ?? read.take('(\\d{1,3})\\s?(min|mins)', (_, __, after) => !after.trim()))) {
    const n = /^half/i.test(m[0]!) ? 0.5 : (NUMBERS[m[0]!.toLowerCase()] ?? Number(m[0]!.replace(',', '.')));
    const more = !m[2] ? 0 : /^a/i.test(m[2]) ? 30 : Number(m[2]);
    const length = Math.round(n * (/^h/i.test(m[1]!) ? 60 : 1)) + more;
    if (length > 0 && length <= 1440) words.length = length;
  }

  const repeat = read.repeat();
  let part: string | undefined;
  if ((m = read.take(`every\\s+(${PART})`))) {
    words.repeat = { every: 'day', gap: 1, days: [], until: null };
    part = m[0]!.toLowerCase();
  } else if (repeat) {
    words.repeat = repeat;
    const until = read.date('(?:until|till|through)\\s+', true);
    if (until) words.repeat = { ...repeat, until };
  }

  if (words.date === undefined) {
    if (read.take('tonight')) {
      words.date = today;
      part = 'evening';
    } else if ((m = read.take(`this\\s+(${PART})`))) {
      words.date = today;
      part = m[0]!.toLowerCase();
    } else {
      const date = read.date();
      if (date !== undefined) words.date = date;
    }
  }
  if (!part && (words.date || words.repeat)) {
    // "Tomorrow morning", but not "Morning run tomorrow".
    m = read.take(`(?:in\\s+the\\s+|at\\s+)?(${PART})`, (_, before, after) => new RegExp(`${CUT}\\s*$`).test(before) && new RegExp(`^\\s*(?:$|[,.!?;)${CUT}]|\\d|(?:at|for|with|from)\\s)`, 'i').test(after)) ?? read.take(`in\\s+the\\s+(${PART})|at\\s+(night)`);
    if (m) part = (m[0] || m[1])!.toLowerCase();
  }

  if (words.minute === undefined) {
    const times: { from: number; to?: number }[] = [];
    const said = part ?? (EVENING.test(whole) ? 'evening' : MORNING.test(whole) ? 'morning' : undefined);
    // "9:30-11", "2pm to 4", "from 9 to 5". Two bare numbers can be anything.
    m = read.take(`(from\\s+|at\\s+|@\\s?)?${CLOCK}\\s?(?:-|–|—|to|until|till)\\s?${CLOCK}`, ([lead, h, min, half, h2, min2, half2]) => {
      if (!lead && !min && !half && !min2 && !half2) return false;
      const to = minuteOf(h2!, min2!, half2!, said);
      let from = minuteOf(h!, min!, half!, said);
      if (from === null || to === null) return false;
      // "11-1pm" begins in the morning, "3-4pm" does not.
      if (!half && half2) {
        const alike = minuteOf(h!, min!, half2!, said);
        if (alike !== null) from = alike <= to ? alike : (alike + 720) % 1440;
      }
      let end = to;
      if (end <= from && !half2) end += 720;
      if (end <= from) end += end + 1440 - from < 720 ? 1440 : 0;
      if (end <= from) return false;
      times.push({ from, to: end });
      return true;
    });
    if (!times.length) {
      const take = (pattern: string, fits?: (after: string) => boolean) =>
        read.take(pattern, ([h, min, half], _, after) => {
          const at = minuteOf(h!, min!, half!, said);
          if (at === null || (fits && !fits(after))) return false;
          times.push({ from: at });
          return true;
        });
      const lead = '(?:at|by|from|@)\\s?';
      const clear = `(?:${lead})?(\\d{1,2})(?:[:.](\\d{2}))?\\s?(am|pm|a\\.m\\.?|p\\.m\\.?)`;
      const before = read.rest;
      if (take(clear) || take(`(?:${lead})?(\\d{1,2}):(\\d{2})()`)) {
        // "At 8am and 8pm" is more than one thing can have.
        if (take(clear)) {
          times.length = 0;
          read.rest = before;
        }
      } else {
        // "At 5" and "at 5.30" are times, "at 5 Main Street" is a place, and "tomorrow 5" is a time again.
        const over = (after: string) => new RegExp(`^\\s*(?:$|[,.!?;)${CUT}]|(?:for|with|in|on)\\s|and\\s+[^\\d\\s])`, 'i').test(after);
        if (!take(`${lead}(\\d{1,2})(?:\\.(\\d{2}))?()`, over) && read.take('(?:at\\s+)?noon')) times.push({ from: 720 });
        const bare = new RegExp(`${CUT}\\s*(\\d{1,2})(?:\\.(\\d{2}))?\\s*$`).exec(read.rest);
        if (!times.length && bare && words.date) {
          const at = minuteOf(bare[1]!, bare[2] ?? '', '', said);
          if (at !== null) {
            times.push({ from: at });
            read.rest = read.rest.slice(0, bare.index + 1);
          }
        }
      }
    }
    const [time] = times;
    if (time) {
      words.minute = time.from;
      if (time.to) words.length = time.to - time.from;
    } else if (part) words.minute = PARTS[part];
  }

  const title = read.title();
  if (!title) return { title: whole };
  words.title = title;
  // Someday has no time and does not repeat.
  if (words.date === null) {
    delete words.minute;
    delete words.repeat;
  }
  if (words.repeat) {
    // Starts on the first day it falls on, and not with a time that is over.
    let from = words.date ?? (now.day && now.day > today ? now.day : today);
    if (words.date === undefined && from === today && words.minute !== undefined && words.minute < now.minute) from = addDays(from, 1);
    const first = nextDay({ date: from, repeat: { ...words.repeat, gap: 1 }, skip: [] }, from) ?? from;
    if (words.repeat.every === 'week' && !words.repeat.days.length) words.repeat = { ...words.repeat, days: [weekdayOf(first)] };
    words.date = first;
    if (words.repeat.until && daysBetween(first, words.repeat.until) < 0) words.repeat = { ...words.repeat, until: null };
  }
  return words;
}

/** What somebody typed into a field for a time. There, even "830" is certain. */
export function readTime(text: string): number | undefined {
  const words = text
    .trim()
    .replace(/^(\d{1,2})\s?h\s?(\d{2})?$/i, (_, hour: string, minutes = '00') => `${hour}:${minutes}`)
    .replace(/^(\d{1,2})(\d{2})(?=\s?(?:[ap]\.?m\.?)?$)/i, '$1:$2');
  const { title, minute } = readPlan(`x at ${words}`, { today: '2000-01-01', minute: 0 });
  return words && title === 'x' ? minute : undefined;
}

/** Whether something was understood apart from the title. */
export const saidMore = (words: PlanWords): boolean => words.date !== undefined || words.minute !== undefined || words.length !== undefined || words.repeat !== undefined || words.frog === true;
