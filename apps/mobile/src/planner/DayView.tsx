import { colors, leftOver, planOn, someday, type Day, type PlanEntry, type PlanItem } from '@frog/core';
import { useMemo, useState, type ReactNode, type Ref } from 'react';
import { View } from 'react-native';
import { REMIND } from '@/data/planner';
import { addPlan } from '@/dialogs/PlanItem';
import { LinkButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { Card } from './Card';
import { moveTo } from './changes';
import { DayPage } from './DayPage';
import { Entry } from './Entry';
import { Frog } from './Frog';
import { QuickAdd } from './QuickAdd';
import { Timeline } from './Timeline';
import type { Now } from './today';

/** So many old things are shown before somebody asks for the rest. */
const OLD = 4;
/** Whether Someday is open. It stays that way until the app is closed. */
let somedayOpen = false;

function Lines({ entries, today, dated, timed }: { entries: PlanEntry[]; today: Day; dated?: boolean; timed?: boolean }) {
  return entries.map((entry, i) => <Entry key={entry.item.id} entry={entry} today={today} dated={dated} timed={timed} first={i === 0} list={dated || timed ? undefined : entries} />);
}

function Quiet({ children }: { children: ReactNode }) {
  return (
    <T size={15} line={22} color={colors.muted} style={{ paddingHorizontal: 18, paddingVertical: 17 }}>
      {children}
    </T>
  );
}

export interface DayViewProps {
  items: ReadonlyMap<string, PlanItem>;
  day: Day;
  now: Now;
  /** One column, with less around everything. */
  tight: boolean;
  /** Hours next to the list. */
  columns: boolean;
  /** Not much room for either of the two. */
  narrow: boolean;
  onAdded: (item: PlanItem) => void;
  quick: Ref<{ focus: () => void }>;
  strip: ReactNode;
  /** How far down the line to type in is. */
  onLine: (y: number) => void;
  onTyping: (typing: boolean) => void;
}

/** Everything about one day. */
export function DayView({ items, day, now, tight, columns, narrow, onAdded, quick, strip, onLine, onTyping }: DayViewProps) {
  const { today } = now;
  const plan = useMemo(() => planOn(items.values(), day), [items, day]);
  const old = useMemo(() => (day === today ? leftOver(items.values(), today) : []), [items, day, today]);
  const later = useMemo(() => (day >= today ? someday(items.values()) : []), [items, day, today]);
  const [allOld, setAllOld] = useState(false);
  const [open, setOpen] = useState(somedayOpen);
  const add = (minute: number) => addPlan({ date: day, minute, remind: REMIND, check: false, onSaved: onAdded });
  // The frog can come from what is on the list of this day, or from what is still left.
  const others = [...plan.todos, ...plan.timed.filter((e) => e.item.check), ...old].filter((e) => !e.done && !e.item.repeat);
  const gap = tight ? 22 : 28;

  const frog = <Frog plan={plan} day={day} today={today} others={others} tight={tight || narrow} />;
  const line = (
    <View onLayout={(e) => onLine(e.nativeEvent.layout.y)}>
      <QuickAdd ref={quick} day={day} now={now} short={narrow} onAdded={onAdded} onTyping={onTyping} />
    </View>
  );
  const todos = (
    <Card title="To do">
      {plan.todos.length ? <Lines entries={plan.todos} today={today} /> : <Quiet>{day < today ? 'There was nothing else to do.' : plan.frog ? 'Nothing else to do. Enjoy it.' : 'Nothing to do yet. Add something above.'}</Quiet>}
    </Card>
  );
  const left = old.length ? (
    <Card title="Left from before" count={old.length} action={<LinkButton label="Move all to today" size={15} color={colors.primary} onPress={() => moveTo(old.map((e) => e.item), today, today)} style={{ alignSelf: 'center' }} />}>
      <Lines entries={allOld ? old : old.slice(0, OLD)} today={today} dated />
      {old.length > OLD && !allOld ? <LinkButton label={`Show all ${old.length}`} size={15} color={colors.muted} onPress={() => setAllOld(true)} style={{ paddingHorizontal: 18, paddingVertical: 10 }} /> : null}
    </Card>
  ) : null;
  const some = later.length ? (
    <View>
      <Press
        aria-expanded={open}
        aria-label={`Someday, ${later.length}`}
        onPress={() => {
          somedayOpen = !open;
          setOpen(!open);
        }}
        hover={{ opacity: 0.75 }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, marginHorizontal: 4, alignSelf: 'flex-start' }}>
        <T bold size={18} selectable={false}>
          Someday
        </T>
        <T size={16} color={colors.muted} selectable={false}>
          {later.length}
        </T>
        <Icon name={open ? 'up' : 'down'} size={20} color={colors.muted} />
      </Press>
      {open ? (
        <View style={{ marginTop: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: '#dfe7dc', borderRadius: 18, overflow: 'hidden' }}>
          <Lines entries={later} today={today} />
        </View>
      ) : null}
    </View>
  ) : null;
  const page = <DayPage plan={plan} day={day} tight={tight} />;

  if (!columns) {
    return (
      <View style={{ gap }}>
        {strip}
        {frog}
        {line}
        {plan.timed.length ? (
          <Card title="Schedule">
            <Lines entries={plan.timed} today={today} timed />
          </Card>
        ) : null}
        {todos}
        {left}
        {some}
        {page}
      </View>
    );
  }
  return (
    <View style={{ gap }}>
      {strip}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 30 }}>
        <View style={{ flex: 1.2, gap }}>
          {frog}
          {line}
          {todos}
          {left}
          {some}
        </View>
        <View style={{ flex: 1, gap }}>
          <Card title="Schedule">
            <Timeline timed={plan.timed} day={day} now={now} onAdd={add} />
          </Card>
          {page}
        </View>
      </View>
    </View>
  );
}
