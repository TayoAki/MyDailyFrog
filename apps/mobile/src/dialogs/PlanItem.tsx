import {
  addDays,
  clockLabel,
  colors,
  dateLabel,
  DAY_NAMES,
  dayLabel,
  dayOf,
  lengthLabel,
  LONG_DAYS,
  monthDay,
  PLAN_LIMITS,
  planRepeatLabel,
  readTime,
  remindLabel,
  weekDays,
  weekdayOf,
  type Day,
  type Id,
  type PlanEntry,
  type PlanItem,
  type PlanRepeat,
} from '@frog/core';
import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { useLibrary } from '@/data/library';
import { REMIND, savePlan, usePlanner, type PlanForm } from '@/data/planner';
import { firstWeekday } from '@/lib/clock';
import { useLive } from '@/lib/hooks';
import { useLayout } from '@/lib/layout';
import { openPage } from '@/lib/open';
import { allowReminders, useReminderNote } from '@/lib/reminders';
import { pickDay } from '@/planner/Calendar';
import { deletePlan, openDeleteMenu, tellWhere } from '@/planner/changes';
import { useClock } from '@/planner/today';
import { Button, LinkButton } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Check, Input, Label, Select, Toggle } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { closeAll, openDialog, openPopover } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { Segments } from '@/ui/Segments';
import { T } from '@/ui/Text';

const NEW: PlanForm = { title: '', note: '', date: null, minute: null, length: null, repeat: null, check: true, frog: false, remind: null, notebookId: null, pageId: null };
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240];
const REMINDERS = [0, 5, 10, 15, 30, 60, 120, 1440];

const formOf = ({ title, note, date, minute, length, repeat, check, frog, remind, notebookId, pageId }: PlanItem): PlanForm => ({ title, note, date, minute, length, repeat, check, frog, remind, notebookId, pageId });

/** Takes out what makes no sense together. Something for someday has no time, for example. */
function tidy(form: PlanForm): PlanForm {
  const timed = form.date !== null && form.minute !== null;
  return {
    ...form,
    title: form.title.trim(),
    note: form.note.trim(),
    ...(form.date === null ? { minute: null, repeat: null, frog: false } : null),
    ...(timed ? null : { remind: null, length: null }),
    check: form.check || !timed || form.frog,
  };
}

// Choosing a time

const STEPS = Array.from({ length: 96 }, (_, i) => i * 15);
const ROW = 40;

function Times({ value, onPick }: { value: number | null; onPick: (minute: number | null) => void }) {
  const [text, setText, read] = useLive('');
  const list = useRef<ScrollViewInstance>(null);
  const words = text.trim();
  const typed = readTime(words);
  const rows = words ? (typed === undefined ? [] : [typed]) : [...new Set([...STEPS, ...(value === null ? [] : [value])])].sort((a, b) => a - b);
  const done = () => {
    const minute = readTime(read().trim());
    if (minute !== undefined) onPick(minute);
  };
  // The morning is where most plans start.
  const y = words ? 0 : Math.max(0, rows.indexOf(value ?? 8 * 60) * ROW - ROW);
  // Browsers do not know `contentOffset`.
  useEffect(() => list.current?.scrollTo({ y, animated: false }), [y]);
  return (
    <View style={{ padding: 8 }}>
      <Input name="Type a time" placeholder="Type a time" value={text} onChangeText={setText} autoFocus={Platform.OS === 'web'} returnKeyType="done" onSubmitEditing={done} box={{ marginBottom: 6 }} />
      <ScrollView ref={list} style={{ height: 262 }} contentOffset={{ x: 0, y }} keyboardShouldPersistTaps="handled">
        {words ? null : <Time label="Any time" on={value === null} onPress={() => onPick(null)} />}
        {rows.map((minute) => (
          <Time key={minute} label={clockLabel(minute)} on={minute === value} onPress={() => onPick(minute)} />
        ))}
        {rows.length ? null : (
          <T size={15} line={22} color={colors.muted} style={{ padding: 10 }}>
            For example 3:40 PM, or noon.
          </T>
        )}
      </ScrollView>
    </View>
  );
}

function Time({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Press aria-selected={on} onPress={onPress} hover={{ backgroundColor: '#f0f5ec' }} style={{ height: ROW, borderRadius: 9, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center' }}>
      <T bold={on} selectable={false} style={{ flex: 1 }}>
        {label}
      </T>
      {on ? <Icon name="check" size={18} color={colors.primary} /> : null}
    </Press>
  );
}

// Repeating

function repeats(date: Day): PlanRepeat[] {
  const on = weekdayOf(date);
  const base = { gap: 1, days: [] as number[], until: null };
  return [
    { ...base, every: 'day' },
    { ...base, every: 'week', days: [1, 2, 3, 4, 5] },
    { ...base, every: 'week', days: [on] },
    { ...base, every: 'week', gap: 2, days: [on] },
    { ...base, every: 'month' },
    { ...base, every: 'year' },
  ];
}

const sameRhythm = (a: PlanRepeat | null, b: PlanRepeat): boolean => a !== null && a.every === b.every && a.gap === b.gap && [...a.days].sort().join() === [...b.days].sort().join();

/** The days of the week something is on, and when it ends. */
function Rhythm({ repeat, date, today, onChange }: { repeat: PlanRepeat; date: Day; today: Day; onChange: (repeat: PlanRepeat) => void }) {
  const days = repeat.days.length ? repeat.days : [weekdayOf(date)];
  return (
    <View style={{ gap: 12, marginTop: 12 }}>
      {repeat.every === 'week' ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', maxWidth: 380 }}>
          {weekDays(today, firstWeekday()).map((d) => {
            const n = weekdayOf(d);
            const on = days.includes(n);
            return (
              <Press
                key={n}
                role="checkbox"
                aria-checked={on}
                aria-label={LONG_DAYS[n]}
                // One day has to stay.
                onPress={() => (on && days.length === 1 ? undefined : onChange({ ...repeat, days: on ? days.filter((x) => x !== n) : [...days, n].sort() }))}
                hover={{ borderColor: colors.primary }}
                style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.white, alignItems: 'center', justifyContent: 'center' }}>
                <T size={14} bold={on} color={on ? colors.white : colors.ink} selectable={false}>
                  {DAY_NAMES[n]!.slice(0, 2)}
                </T>
              </Press>
            );
          })}
        </View>
      ) : null}
      <Select name="Until" label={false} value={repeat.until ? `Until ${dateLabel(repeat.until, today)}` : 'No end'} onOpen={(anchor) => pickDay(anchor, { value: repeat.until, today, min: date, none: 'No end', onPick: (until) => onChange({ ...repeat, until }) })} />
    </View>
  );
}

// The dialog

export interface PlanStart extends Partial<PlanForm> {
  /** Shows where it went, if that is somewhere else. */
  onSaved?: (item: PlanItem) => void;
}

function PlanDialog({ entry, start, onDone }: { entry: PlanEntry | null; start: PlanStart; onDone: () => void }) {
  const { compact } = useLayout();
  const { today, minute: now } = useClock();
  const { onSaved, ...first } = start;
  // It may have been changed on another device since it was drawn.
  const item = usePlanner((s) => (entry ? (s.items.get(entry.item.id) ?? entry.item) : null));
  const day = item?.repeat ? (entry?.day ?? null) : null;
  const [form, setForm, read] = useLive<PlanForm>(item ? formOf(item) : { ...NEW, date: today, ...first });
  const saved = useRef(false);
  const [only, setOnly] = useState(false);
  const notebooks = useLibrary((s) => s.items);
  const note = useReminderNote();
  const set = (change: Partial<PlanForm>) => setForm({ ...read(), ...change });
  const { date, minute, length, repeat, remind } = form;
  const timed = date !== null && minute !== null;
  const ready = form.title.trim() !== '';
  const notebook = notebooks.find((n) => n.id === form.notebookId);

  const save = () => {
    const next = tidy(read());
    if (!next.title || saved.current) return;
    saved.current = true;
    const { item: kept } = savePlan(next, item, only ? day : null);
    onDone();
    onSaved?.(kept);
    if (kept.remind !== null && kept.remind !== item?.remind) void allowReminders();
  };
  const setTime = (next: number | null) =>
    // Something with a time is an appointment, and somebody wants to hear about it. Both can be changed.
    set({ minute: next, ...(minute === null && next !== null ? { remind: remind ?? REMIND, check: item ? form.check : false } : null) });

  // Two next to each other are narrow on a phone, so there they go without a picture.
  const half = { flexGrow: 1, flexShrink: 1, flexBasis: '45%', ...(compact ? { paddingLeft: 14, paddingRight: 10, gap: 6 } : null) } as const;
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 } as const;
  return (
    <Dialog
      title={item ? 'Edit plan' : 'Add to planner'}
      onClose={onDone}
      footer={
        <>
          {item ? (
            <LinkButton
              icon="trash"
              label="Delete"
              color={colors.record}
              onPress={(e) => {
                if (!day) return (onDone(), deletePlan(item));
                openDeleteMenu(e.currentTarget as ViewInstance, { item, day, done: false }, today, onDone);
              }}
              style={{ marginRight: 'auto', alignSelf: 'center' }}
            />
          ) : null}
          {compact && item ? null : <Button label="Cancel" onPress={onDone} />}
          <Button kind="primary" label={item ? 'Save' : 'Add'} disabled={!ready} onPress={save} style={{ minWidth: 120 }} />
        </>
      }>
      {day ? (
        <Segments
          name="What to change"
          value={only ? 'only' : 'every'}
          options={[
            { value: 'every', label: 'Every time' },
            { value: 'only', label: `Only ${dateLabel(day, today)}` },
          ]}
          onChange={(to) => {
            setOnly(to === 'only');
            // The day is another one, or the first one of all.
            set(to === 'only' ? { date: day, repeat: null } : { date: item!.date, repeat: item!.repeat });
          }}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      <Input name="What do you want to do?" placeholder="What do you want to do?" value={form.title} onChangeText={(title) => set({ title })} autoFocus={!form.title} maxLength={PLAN_LIMITS.title} returnKeyType="done" onSubmitEditing={save} />
      <View style={row}>
        <Select
          name={repeat ? 'Starts' : 'Day'}
          icon={compact ? undefined : 'calendar'}
          value={!date ? 'Someday' : repeat ? `From ${dateLabel(date, today)}` : dayLabel(date, today)}
          style={half}
          onOpen={(anchor) => pickDay(anchor, { value: date, today, none: repeat || only ? undefined : 'Someday', onPick: (to) => set({ date: to }) })}
        />
        <Select
          name="Time"
          icon={compact ? undefined : 'clock'}
          value={timed ? clockLabel(minute) : 'Any time'}
          disabled={!date}
          style={half}
          onOpen={(anchor) =>
            openPopover(
              anchor,
              (close) => (
                <Times
                  value={minute}
                  onPick={(to) => {
                    close();
                    setTime(to);
                  }}
                />
              ),
              { name: 'Choose a time', width: 230 },
            )
          }
        />
      </View>
      {timed ? (
        <View style={row}>
          <Select
            name="Length"
            value={length ? `${compact ? '' : 'For '}${lengthLabel(length)}` : 'No set end'}
            style={half}
            onOpen={(anchor) =>
              openMenu(anchor, [
                { label: 'No set end', checked: !length, run: () => set({ length: null }) },
                ...[...new Set([...LENGTHS, ...(length ? [length] : [])])].sort((a, b) => a - b).map((n) => ({ label: lengthLabel(n), hint: `until ${clockLabel((minute + n) % 1440)}`, checked: n === length, run: () => set({ length: n }) })),
              ])
            }
          />
          <Select
            name="Reminder"
            icon={compact ? undefined : 'bell'}
            value={remindLabel(remind)}
            style={half}
            onOpen={(anchor) =>
              openMenu(
                anchor,
                [null, ...new Set([...REMINDERS, ...(remind === null ? [] : [remind])])].sort((a, b) => (a ?? -1) - (b ?? -1)).map((n) => ({ label: remindLabel(n), checked: n === remind, run: () => set({ remind: n }) })),
              )
            }
          />
        </View>
      ) : null}
      {timed && remind !== null && note ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 2, marginTop: 9, marginHorizontal: 4 }}>
          <T size={14} line={21} color={colors.muted}>
            {note.text}
          </T>
          {note.action ? <LinkButton label={note.action.label} size={14} onPress={() => void note.action!.run()} style={{ minHeight: 21 }} /> : null}
        </View>
      ) : null}
      {only ? null : (
        <Select
          name="Repeat"
          icon="repeat"
          value={date && repeat ? planRepeatLabel({ ...repeat, until: null }, date, today) : 'Does not repeat'}
          disabled={!date}
          style={{ marginTop: 10 }}
          onOpen={(anchor) =>
            openMenu(
              anchor,
              [
                { label: 'Does not repeat', checked: !repeat, run: () => set({ repeat: null }) },
                'divider',
                ...repeats(date!).map((r) => ({ label: planRepeatLabel(r, date!, today), checked: sameRhythm(repeat, r), run: () => set({ repeat: { ...r, until: repeat?.until ?? null } }) })),
              ],
              { width: 290 },
            )
          }
        />
      )}
      {date && repeat && !only ? <Rhythm repeat={repeat} date={date} today={today} onChange={(to) => set({ repeat: to })} /> : null}

      {date ? (
        <View style={{ marginTop: 20, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name="frog" size={26} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <T bold line={23}>
                {repeat ? 'The frog of these days' : `The frog of ${date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : monthDay(date, today)}`}
              </T>
              <T size={14} line={20} color={colors.muted}>
                The one thing that matters most. Do it first.
              </T>
            </View>
            <Toggle name="Make it the frog" value={form.frog} onChange={(frog) => set({ frog })} />
          </View>
          {timed && !form.frog ? <Check label="Tick it off when it’s done" value={form.check} onChange={(check) => set({ check })} /> : null}
        </View>
      ) : null}

      <Label style={{ marginTop: 26 }}>Note</Label>
      <Input name="Note" placeholder="Anything you need to remember" value={form.note} onChangeText={(text) => set({ note: text })} grow={150} maxLength={PLAN_LIMITS.note} />
      <Label style={{ marginTop: 26 }}>Notebook</Label>
      <Select
        name="Notebook"
        icon="book"
        value={form.notebookId ? `${notebook?.title ?? 'A notebook that is gone'}${form.pageId ? ', one page' : ''}` : 'None'}
        onOpen={(anchor) =>
          openMenu(
            anchor,
            [
              { label: 'None', checked: !form.notebookId, run: () => set({ notebookId: null, pageId: null }) },
              'divider',
              ...notebooks
                .filter((n) => !n.trashedAt)
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .map((n) => ({ label: n.title, checked: n.id === form.notebookId, run: () => n.id !== form.notebookId && set({ notebookId: n.id, pageId: null }) })),
            ],
            { width: compact ? 290 : 380 },
          )
        }
      />
      {notebook ? (
        <LinkButton
          icon="external"
          label={`Open ${notebook.title}`}
          onPress={() => {
            closeAll();
            openPage(notebook.id, form.pageId);
          }}
          style={{ marginTop: 10, marginLeft: 4 }}
        />
      ) : null}
      {date === today && timed && minute < now && !item && !repeat ? (
        <T size={14} line={21} color={colors.muted} style={{ marginTop: 14 }}>
          This time has passed today.
        </T>
      ) : null}
    </Dialog>
  );
}

export function addPlan(start: PlanStart = {}): void {
  openDialog((close) => <PlanDialog entry={null} start={start} onDone={close} />);
}

/** The same from somewhere else in the app. Says where to find it afterwards. */
export const planFrom = (start: PlanStart): void => addPlan({ ...start, onSaved: (item) => tellWhere(item, dayOf()) });

/** Opens something from the planner. For something that repeats, `entry.day` is the day somebody pressed on. */
export function editPlan(entry: PlanEntry): void {
  openDialog((close) => <PlanDialog entry={entry} start={{}} onDone={close} />);
}
