import { colors, DAY_NAMES, dayLabel, longDay, monthDays, progress, sameMonth, weekDays, weekdayOf, type Day, type DayPlan, type PlanEntry } from '@frog/core';
import { View } from 'react-native';
import { addPlan, editPlan } from '@/dialogs/PlanItem';
import { firstWeekday } from '@/lib/clock';
import { LinkButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { Card } from './Card';
import { Entry, entryLabel, FADED } from './Entry';
import { fullness } from './WeekStrip';
import { inOrder, shortClock, type SpanProps } from './WeekView';

const LINE = '#e8eee5';

function Item({ entry, today, narrow }: { entry: PlanEntry; today: Day; narrow: boolean }) {
  const { item, done } = entry;
  return (
    <Press aria-label={entryLabel(entry, today)} onPress={() => editPlan(entry)} hover={{ backgroundColor: item.frog ? '#d3eac2' : '#eef4e9' }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 21, borderRadius: 6, paddingHorizontal: 5, backgroundColor: item.frog ? colors.mint : 'transparent' }}>
      {item.frog ? <Icon name="frog" size={14} color={colors.primary} /> : <View style={{ width: 6, height: 6, borderRadius: item.check ? 1.5 : 3, backgroundColor: done ? '#c3d3c3' : '#7fae8b' }} />}
      <T size={13} numberOfLines={1} color={done ? FADED : colors.ink} selectable={false} style={{ flex: 1, textDecorationLine: done ? 'line-through' : 'none' }}>
        {item.minute !== null && !narrow ? <T size={13} color={colors.muted}>{`${shortClock(item.minute)} `}</T> : null}
        {item.title}
      </T>
    </Press>
  );
}

/** A month at a glance. On a phone the chosen day is under it. */
export function MonthView({ plans, day, today, tight, onOpen, onAdded, narrow, onDay }: SpanProps & { narrow: boolean; onDay: (day: Day) => void }) {
  const first = firstWeekday();
  const days = monthDays(day, first);
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  const names = weekDays(today, first);
  if (tight) {
    const chosen = plans.get(day);
    return (
      <View style={{ gap: 22 }}>
        <View style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: '#dfe7dc', borderRadius: 18, paddingHorizontal: 6, paddingVertical: 8 }}>
          <View style={{ flexDirection: 'row' }} aria-hidden>
            {names.map((d) => (
              <T key={d} size={13} center color={colors.muted} style={{ flex: 1, lineHeight: 24 }}>
                {DAY_NAMES[weekdayOf(d)]!.slice(0, 2)}
              </T>
            ))}
          </View>
          {weeks.map((week) => (
            <View key={week[0]} style={{ flexDirection: 'row' }}>
              {week.map((d) => {
                const on = d === day;
                const plan = plans.get(d);
                const { done, all } = plan ? progress(plan) : { done: 0, all: 0 };
                const some = plan ? Math.min(3, inOrder(plan).length) : 0;
                return (
                  <Press key={d} aria-label={`${longDay(d, today)}, ${fullness(plan)}`} aria-selected={on} onPress={() => onDay(d)} style={{ flex: 1, height: 50, alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ width: 42, height: 46, borderRadius: 13, alignItems: 'center', paddingTop: 8, backgroundColor: on ? colors.primary : d === today ? colors.mint : 'transparent' }}>
                      <T size={16} line={21} bold={on || d === today} color={on ? colors.white : sameMonth(d, day) ? colors.ink : '#9aaaa0'} selectable={false}>
                        {Number(d.slice(8))}
                      </T>
                      <View style={{ flexDirection: 'row', gap: 2.5, height: 5, marginTop: 3 }}>
                        {Array.from({ length: some }, (_, i) => (
                          <View key={i} style={{ width: 4.5, height: 4.5, borderRadius: 2.25, backgroundColor: on ? '#b8dba3' : all > 0 && done === all ? '#c3d3c3' : '#7fae8b' }} />
                        ))}
                      </View>
                    </View>
                  </Press>
                );
              })}
            </View>
          ))}
        </View>
        <Card title={dayLabel(day, today)} action={<LinkButton label="Open this day" after="right" size={15} color={colors.primary} onPress={() => onOpen(day)} style={{ alignSelf: 'center' }} />}>
          {chosen ? inOrder(chosen).map((entry, i) => <Entry key={entry.item.id} entry={entry} today={today} first={i === 0} />) : null}
          <LinkButton icon="plus" label="Add something" size={15} color={colors.muted} onPress={() => addPlan({ date: day, onSaved: onAdded })} style={{ paddingHorizontal: 18, height: 48, alignItems: 'center', alignSelf: 'stretch', borderTopWidth: chosen ? 1 : 0, borderColor: LINE }} />
        </Card>
      </View>
    );
  }
  const most = weeks.length > 5 ? 3 : 4;
  return (
    <View style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: '#dfe7dc', borderRadius: 18, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: LINE }} aria-hidden>
        {names.map((d) => (
          <T key={d} size={14} center color={colors.muted} style={{ flex: 1, lineHeight: 38 }}>
            {DAY_NAMES[weekdayOf(d)]}
          </T>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={week[0]} style={{ flexDirection: 'row', borderTopWidth: w ? 1 : 0, borderColor: LINE }}>
          {week.map((d, i) => {
            const plan = plans.get(d);
            const list = plan ? inOrder(plan) : [];
            // The last line says how many more there are.
            const shown = list.length > most ? list.slice(0, most - 1) : list;
            const on = d === today;
            return (
              <View key={d} style={{ flex: 1, minWidth: 0, height: 34 + most * 23, borderLeftWidth: i ? 1 : 0, borderColor: LINE, backgroundColor: sameMonth(d, day) ? colors.white : '#fafbf7' }}>
                <Press aria-label={`${longDay(d, today)}, ${fullness(plan)}`} onPress={() => onOpen(d)} hover={{ backgroundColor: '#f3f8ef' }} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, paddingTop: 4, paddingHorizontal: 5 }}>
                  <View style={{ alignSelf: 'flex-start', minWidth: 27, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.primary : 'transparent' }}>
                    <T size={15} bold={on} color={on ? colors.white : sameMonth(d, day) ? colors.ink : '#9aaaa0'} selectable={false}>
                      {Number(d.slice(8))}
                    </T>
                  </View>
                </Press>
                <View pointerEvents="box-none" style={{ marginTop: 32, paddingHorizontal: narrow ? 2 : 4, gap: 2 }}>
                  {shown.map((entry) => (
                    <Item key={entry.item.id} entry={entry} today={today} narrow={narrow} />
                  ))}
                  {list.length > shown.length ? (
                    <T size={13} color={colors.muted} selectable={false} style={{ paddingLeft: 6, lineHeight: 20, pointerEvents: 'none' }}>
                      {`+${list.length - shown.length} more`}
                    </T>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
