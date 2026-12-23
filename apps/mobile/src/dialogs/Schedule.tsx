import { clockLabel, colors, LONG_DAYS, ordinal, pageName, timingLabel, whenLabel, zoneLabel, type Id, type Repeat, type Schedule, type Timing } from '@frog/core';
import { getCalendars } from 'expo-localization';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, type ViewInstance } from 'react-native';
import { api, ApiError } from '@/data/api';
import { placeOf, useLibrary } from '@/data/library';
import { remote, useSession, type Place } from '@/data/session';
import { useBook, useNotebook } from '@/data/useNotebook';
import type { Editor } from '@/editor/editor';
import { useNow } from '@/lib/hooks';
import { useLayout } from '@/lib/layout';
import { allowNotifications } from '@/lib/notifications';
import { Button, IconButton, LinkButton, Spinner } from '@/ui/Button';
import { confirm, Dialog } from '@/ui/Dialog';
import { Check, Input, Label, Problem, Select, Toggle } from '@/ui/Field';
import { openMenu } from '@/ui/Menu';
import { complain, openDialog, toast, type MenuItem } from '@/ui/overlay';
import { T } from '@/ui/Text';

type Item = Schedule & { place: Place };

interface Start {
  notebookId: Id;
  task?: string;
  editing?: Item;
}

const REPEATS: { repeat: Repeat; label: string; page: string }[] = [
  { repeat: 'once', label: 'Once', page: 'New page' },
  { repeat: 'daily', label: 'Every day', page: 'New page each day' },
  { repeat: 'weekdays', label: 'Every weekday', page: 'New page each day' },
  { repeat: 'weekly', label: 'Every week', page: 'New page each week' },
  { repeat: 'monthly', label: 'Every month', page: 'New page each month' },
];

/** One city for each clock people live by, from west to east. */
const ZONES =
  'Pacific/Honolulu America/Anchorage America/Los_Angeles America/Phoenix America/Denver America/Mexico_City America/Chicago America/Bogota America/New_York America/Toronto America/Halifax America/Santiago America/Argentina/Buenos_Aires America/Sao_Paulo Atlantic/Azores Europe/Lisbon Europe/London Africa/Lagos Europe/Madrid Europe/Paris Europe/Berlin Europe/Rome Europe/Stockholm Africa/Johannesburg Africa/Cairo Europe/Athens Europe/Sofia Europe/Kyiv Europe/Istanbul Africa/Nairobi Asia/Riyadh Asia/Dubai Asia/Karachi Asia/Kolkata Asia/Dhaka Asia/Bangkok Asia/Jakarta Asia/Ho_Chi_Minh Asia/Singapore Asia/Manila Asia/Hong_Kong Asia/Shanghai Australia/Perth Asia/Seoul Asia/Tokyo Australia/Brisbane Australia/Sydney Pacific/Auckland'.split(
    ' ',
  );

const here = (): string => getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Today and the two months after it. */
const nextDays = (): Date[] => Array.from({ length: 62 }, (_, i) => new Date(new Date().setHours(12, 0, 0, 0) + i * 86_400_000));
const dayLabel = (d: Date): string => whenLabel(d.getTime()).replace(/ at .*$/, '');

function dayOf(t: Timing): string | null {
  if (t.repeat === 'weekly') return LONG_DAYS[t.weekday]!;
  if (t.repeat === 'monthly') return `On the ${ordinal(t.monthday)}`;
  if (t.repeat === 'once') return dayLabel(new Date(`${t.date}T12:00:00`));
  return null;
}

/** The parts of "Every Monday · 9:00 AM · New York". */
function When({ timing, onChange }: { timing: Timing; onChange: (timing: Timing) => void }) {
  const set = (change: Partial<Timing>) => onChange({ ...timing, ...change });
  const home = here();
  const day = dayOf(timing);
  const days = (): MenuItem[] => {
    if (timing.repeat === 'weekly') return [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({ label: LONG_DAYS[weekday]!, checked: weekday === timing.weekday, run: () => set({ weekday }) }));
    if (timing.repeat === 'monthly') return Array.from({ length: 31 }, (_, i) => ({ label: ordinal(i + 1), checked: i + 1 === timing.monthday, run: () => set({ monthday: i + 1 }) }));
    return nextDays().map((d) => ({ label: dayLabel(d), checked: isoDay(d) === timing.date, run: () => set({ date: isoDay(d) }) }));
  };
  const minutes = [...new Set([...Array.from({ length: 48 }, (_, i) => i * 30), timing.minute])].sort((a, b) => a - b);
  const half = { flexGrow: 1, flexBasis: '46%' } as const;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
      <Select
        name="How often"
        value={REPEATS.find((r) => r.repeat === timing.repeat)!.label}
        style={half}
        onOpen={(anchor) => openMenu(anchor, REPEATS.map((r) => ({ label: r.label, checked: r.repeat === timing.repeat, run: () => set({ repeat: r.repeat, date: r.repeat === 'once' ? (timing.date ?? isoDay(nextDays()[1]!)) : undefined }) })))}
      />
      {day ? <Select name="Day" value={day} style={half} onOpen={(anchor) => openMenu(anchor, days())} /> : null}
      <Select name="Time" value={clockLabel(timing.minute)} style={half} onOpen={(anchor) => openMenu(anchor, minutes.map((minute) => ({ label: clockLabel(minute), checked: minute === timing.minute, run: () => set({ minute }) })))} />
      <Select
        name="Time zone"
        value={zoneLabel(timing.timezone)}
        style={half}
        onOpen={(anchor) =>
          openMenu(anchor, [
            { label: zoneLabel(home), detail: 'Where you are now', checked: timing.timezone === home, run: () => set({ timezone: home }) },
            'divider',
            ...[...new Set([...ZONES, timing.timezone])].filter((z) => z !== home).map((timezone) => ({ label: zoneLabel(timezone), checked: timezone === timing.timezone, run: () => set({ timezone }) })),
          ])
        }
      />
    </View>
  );
}

function Form({ start, others, onList, onDone }: { start: Start; others: number; onList: () => void; onDone: () => void }) {
  const { editing, notebookId } = start;
  const { compact } = useLayout();
  const notebook = useNotebook(notebookId);
  const pages = useBook(notebook, (s) => s.pages);
  const title = useBook(notebook, (s) => s.summary?.title ?? 'This notebook');
  const [task, setTask] = useState(editing?.task ?? start.task ?? '');
  const [timing, setTiming] = useState<Timing>(() => editing?.timing ?? { repeat: 'weekly', weekday: 1, monthday: 1, minute: 540, timezone: here() });
  const [pageId, setPageId] = useState<Id | null>(editing?.pageId ?? null);
  const [notify, setNotify] = useState(editing?.notify ?? true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const at = pages.findIndex((p) => p.id === pageId);
  const fresh = REPEATS.find((r) => r.repeat === timing.repeat)!.page;

  const saveIt = async () => {
    setBusy(true);
    setProblem('');
    try {
      const r = remote(editing?.place ?? placeOf(notebookId));
      const input = { task: task.trim(), timing, pageId: at === -1 ? null : pageId, notify };
      // The browser or phone asks for permission here, right after the person wanted to be told.
      if (notify) await allowNotifications().catch(() => false);
      if (notebook.unsent) await notebook.sync();
      const saved = editing ? await api.updateSchedule(r, editing.id, input) : await api.addSchedule(r, notebookId, input);
      onDone();
      toast(saved.nextRunAt ? `Saved. Pip starts ${whenLabel(saved.nextRunAt).replace(/^To/, 'to').replace(/^(?=[A-Z])/, 'on ')}.` : 'Saved.');
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={editing ? 'Edit task' : 'Schedule Pip'}
      height={650}
      onClose={onDone}
      problem={problem}
      footer={
        <>
          {others ? <LinkButton label={`Your tasks (${others})`} color={colors.muted} onPress={onList} style={{ marginRight: 'auto', alignSelf: 'center' }} /> : null}
          {/* On a phone there is no room for it, and a cross to close. */}
          {compact && others ? null : <Button label="Cancel" onPress={onDone} />}
          <Button kind="primary" label="Save schedule" busy={busy} disabled={task.trim().length < 3} onPress={saveIt} style={{ minWidth: compact ? 0 : 192 }} />
        </>
      }>
      <Label>Task</Label>
      <Input name="Task" value={task} onChangeText={setTask} placeholder="Find new studies on photosynthesis." grow={115} maxLength={2000} autoFocus={!task && !compact} />
      <Label style={{ marginTop: 32 }}>Repeat</Label>
      <Select name="Repeat" value={timingLabel(timing)} expanded={open} onOpen={() => setOpen(!open)} />
      {open ? <When timing={timing} onChange={(t) => (setTiming(t), setProblem(''))} /> : null}
      <Label style={{ marginTop: 32 }}>Destination</Label>
      <Select
        name="Destination"
        value={`${title} / ${at === -1 ? fresh : pageName(pages[at]!, at)}`}
        onOpen={(anchor) =>
          openMenu(
            anchor,
            [
              { label: fresh, icon: 'plus', checked: at === -1, run: () => setPageId(null) },
              'divider',
              { heading: 'Add to a page while there is room' },
              ...pages.map((p, i) => ({ label: `${i + 1}. ${pageName(p, i)}`, checked: i === at, run: () => setPageId(p.id) })),
            ],
            { width: compact ? 300 : 420 },
          )
        }
      />
      <View style={{ height: 27 }} />
      <Check label="Notify me when it’s ready" value={notify} onChange={setNotify} />
    </Dialog>
  );
}

function Task({ item, onEdit, onChange }: { item: Item; onEdit: () => void; onChange: (item: Item | null) => void }) {
  const more = useRef<ViewInstance>(null);
  const now = useNow();
  const title = useLibrary((s) => s.items.find((n) => n.id === item.notebookId)?.title ?? 'A notebook that is gone');
  const r = remote(item.place);
  const next = item.enabled && item.nextRunAt ? `Next: ${whenLabel(item.nextRunAt, now)}` : item.timing.repeat === 'once' && item.lastRunAt ? 'Done' : 'Paused';
  const menu = () =>
    openMenu(
      more.current!,
      [
        { label: 'Do it now', icon: 'play', run: () => void api.runSchedule(r, item.id).then(() => toast(`Pip is working on it. You will find it in ${title}.`), complain) },
        { label: 'Edit', icon: 'pen', run: onEdit },
        'divider',
        {
          label: 'Delete',
          icon: 'trash',
          danger: true,
          run: () =>
            confirm({
              title: 'Delete this task?',
              body: `“${item.task}” will not run again. Pages it made stay where they are.`,
              action: 'Delete',
              danger: true,
              run: async () => {
                await api.deleteSchedule(r, item.id);
                onChange(null);
              },
            }),
        },
      ],
      { align: 'end' },
    );
  return (
    <View style={{ borderWidth: 1, borderColor: '#d8e1d5', borderRadius: 14, paddingLeft: 16, paddingRight: 10, paddingVertical: 12, gap: 3 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T bold line={23} numberOfLines={3} style={{ flex: 1 }}>
          {item.task}
        </T>
        <Toggle
          name={item.enabled ? 'Pause this task' : 'Go on with this task'}
          value={item.enabled}
          onChange={(on) => {
            onChange({ ...item, enabled: on });
            api.enableSchedule(r, item.id, on).then(
              (s) => onChange({ ...s, place: item.place }),
              (error) => {
                onChange(item);
                complain(error);
              },
            );
          }}
        />
        <IconButton ref={more} icon="more" tip="Options for this task" size={40} aria-haspopup="menu" onPress={menu} />
      </View>
      <T size={15} line={22} color={colors.muted}>
        {timingLabel(item.timing)}
      </T>
      <T size={15} line={22} color={colors.muted}>
        {title} · {next}
      </T>
      {item.lastError ? <Problem>{`Last time: ${item.lastError}`}</Problem> : null}
    </View>
  );
}

/** The form from the design, and the list of everything Pip does later. */
function Schedules({ start, close }: { start: Start | null; close: () => void }) {
  const [form, setForm] = useState(start);
  const [items, setItems] = useState<Item[] | null>(null);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    setProblem('');
    try {
      const places: Place[] = useSession.getState().own ? ['cloud', 'own'] : ['cloud'];
      const lists = await Promise.all(places.map(async (place) => (await api.schedules(remote(place))).map((s) => ({ ...s, place }))));
      setItems(lists.flat());
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (form) return <Form start={form} others={form.editing ? 0 : (items?.length ?? 0)} onList={() => setForm(null)} onDone={close} />;
  return (
    <Dialog
      title="Scheduled tasks"
      onClose={close}
      footer={
        <>
          <Button label="Close" onPress={close} />
          {start ? <Button kind="primary" label="New task" onPress={() => setForm({ notebookId: start.notebookId })} style={{ minWidth: 150 }} /> : null}
        </>
      }>
      {problem ? (
        <View style={{ gap: 14 }}>
          <Problem>{problem}</Problem>
          <LinkButton icon="refresh" label="Try again" onPress={() => void load()} />
        </View>
      ) : !items ? (
        <Spinner />
      ) : items.length ? (
        <View style={{ gap: 12 }}>
          {items.map((item) => (
            <Task key={item.id} item={item} onEdit={() => setForm({ notebookId: item.notebookId, editing: item })} onChange={(next) => setItems((all) => (all ?? []).flatMap((i) => (i.id === item.id ? (next ? [next] : []) : [i])))} />
          ))}
        </View>
      ) : (
        <T size={17} line={27} color={colors.muted}>
          Pip has nothing planned. Open a notebook, ask Pip, and choose Schedule to have something done every day, week or month.
        </T>
      )}
    </Dialog>
  );
}

/** Plans a task for the open notebook. */
export function schedulePip(editor: Editor, task = ''): void {
  openDialog((close) => <Schedules start={{ notebookId: editor.notebook.id, task }} close={close} />);
}

export function openSchedules(): void {
  openDialog((close) => <Schedules start={null} close={close} />);
}
