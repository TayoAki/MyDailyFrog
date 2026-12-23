import { clockLabel, colors, DAY_NAMES, LONG_DAYS, longDay, monthDay, weekDays, weekdayOf, type Day, type DayPlan, type PlanEntry, type PlanItem } from '@frog/core';
import { useRef } from 'react';
import { View, type ViewInstance } from 'react-native';
import { addPlan, editPlan } from '@/dialogs/PlanItem';
import { firstWeekday } from '@/lib/clock';
import { IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { Entry, entryLabel, FADED, Tick } from './Entry';
import { openEntryMenu } from './entryMenu';
import { fullness } from './WeekStrip';

/** "3 PM" or "3:30 PM". */
export const shortClock = (minute: number): string => clockLabel(minute).replace(':00', '');

/** Everything on a day in the order somebody would do it: the frog first, then by time, then the rest. */
export function inOrder({ frog, timed, todos }: DayPlan): PlanEntry[] {
  return [...(frog ? [frog] : []), ...timed.filter((e) => e !== frog), ...todos];
}

function Note({ entry, today, narrow }: { entry: PlanEntry; today: Day; narrow: boolean }) {
  const { item, done } = entry;
  const node = useRef<ViewInstance>(null);
  const look = item.frog ? { back: colors.mint, edge: colors.mint } : item.check ? { back: colors.white, edge: '#dfe7dc' } : { back: '#f1f6ed', edge: '#f1f6ed' };
  // Words are longer than what is left next to the box in a narrow column, so there they stand under it.
  const under = narrow && item.check;
  const pad = { paddingHorizontal: narrow ? 6 : 8, paddingVertical: 7 };
  return (
    <View style={{ borderRadius: 10, borderWidth: 1, borderColor: look.edge, backgroundColor: look.back }}>
      <Press ref={node} aria-label={entryLabel(entry, today)} onPress={() => editPlan(entry)} onLongPress={() => openEntryMenu(node.current!, entry, today, { align: 'start' })} style={[pad, item.check && !narrow ? { paddingLeft: 33 } : null]}>
        {item.frog || item.minute !== null || under ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 17, paddingLeft: under ? 22 : 0, marginBottom: under ? 3 : 0 }}>
            {item.frog ? <Icon name="frog" size={15} color={colors.primary} /> : null}
            {item.frog || item.minute !== null ? (
              <T size={13} line={17} color={item.frog ? colors.primary : colors.muted} numberOfLines={1} selectable={false}>
                {item.minute !== null ? shortClock(item.minute) : 'Frog'}
              </T>
            ) : null}
          </View>
        ) : null}
        <T bold={item.frog} size={14} line={19} numberOfLines={4} color={done ? FADED : colors.ink} selectable={false} style={{ textDecorationLine: done ? 'line-through' : 'none' }}>
          {item.title}
        </T>
      </Press>
      {item.check ? (
        <View style={{ position: 'absolute', left: pad.paddingHorizontal, top: narrow ? 7 : 8 }}>
          <Tick entry={entry} today={today} size={narrow ? 17 : 18} />
        </View>
      ) : null}
    </View>
  );
}

export interface SpanProps {
  plans: Map<Day, DayPlan>;
  day: Day;
  today: Day;
  tight: boolean;
  /** Opens a day on its own. */
  onOpen: (day: Day) => void;
  onAdded: (item: PlanItem) => void;
}

/** Seven days side by side, or one under the other on a phone. */
export function WeekView({ plans, day, today, tight, onOpen, onAdded, narrow }: SpanProps & { narrow: boolean }) {
  const days = weekDays(day, firstWeekday());
  const add = (date: Day) => addPlan({ date, onSaved: onAdded });
  if (tight) {
    return (
      <View style={{ gap: 14 }}>
        {days.map((d) => {
          const plan = plans.get(d);
          return (
            <View key={d} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: d === today ? '#a9cf94' : '#dfe7dc', borderRadius: 18, overflow: 'hidden', opacity: d < today ? 0.8 : 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 6, backgroundColor: d === today ? colors.mint : '#f6f9f4' }}>
                <Press aria-label={`${longDay(d, today)}, ${fullness(plan)}`} onPress={() => onOpen(d)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, height: 46 }}>
                  <T bold size={17} selectable={false}>
                    {LONG_DAYS[weekdayOf(d)]}
                  </T>
                  <T size={15} color={d === today ? colors.primary : colors.muted} selectable={false}>
                    {d === today ? 'today' : monthDay(d, today)}
                  </T>
                </Press>
                <IconButton icon="plus" tip={`Add something on ${longDay(d, today)}`} size={40} iconSize={20} color={colors.muted} onPress={() => add(d)} />
              </View>
              {plan ? inOrder(plan).map((entry, i) => <Entry key={entry.item.id} entry={entry} today={today} first={i === 0} />) : null}
            </View>
          );
        })}
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', backgroundColor: colors.white, borderWidth: 1, borderColor: '#dfe7dc', borderRadius: 18, overflow: 'hidden', minHeight: 520 }}>
      {days.map((d, i) => {
        const plan = plans.get(d);
        const on = d === today;
        return (
          <View key={d} style={{ flex: 1, borderLeftWidth: i ? 1 : 0, borderColor: '#e8eee5', backgroundColor: on ? '#fbfdf9' : colors.white }}>
            <Press aria-label={`${longDay(d, today)}, ${fullness(plan)}`} onPress={() => onOpen(d)} hover={{ backgroundColor: '#eef4e9' }} style={{ alignItems: 'center', paddingTop: 11, paddingBottom: 9, borderBottomWidth: 1, borderColor: '#e8eee5' }}>
              <T size={13} line={18} color={on ? colors.primary : colors.muted} bold={on} selectable={false}>
                {DAY_NAMES[weekdayOf(d)]}
              </T>
              <View style={{ minWidth: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.primary : 'transparent' }}>
                <T bold size={19} color={on ? colors.white : d < today ? colors.muted : colors.ink} selectable={false}>
                  {Number(d.slice(8))}
                </T>
              </View>
            </Press>
            <View style={{ flex: 1, padding: narrow ? 4 : 7, gap: 6 }}>
              {plan ? inOrder(plan).map((entry) => <Note key={entry.item.id} entry={entry} today={today} narrow={narrow} />) : null}
              <Press tip={`Add something on ${longDay(d, today)}`} onPress={() => add(d)} hover={{ backgroundColor: '#f0f5ec' }} style={{ flexGrow: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', paddingTop: 9 }}>
                <Icon name="plus" size={18} color="#a5b3ab" />
              </Press>
            </View>
          </View>
        );
      })}
    </View>
  );
}
