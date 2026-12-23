import { addDays, addMonths, colors, DAY_NAMES, dayLabel, longDay, monthDays, monthLabel, sameMonth, weekDays, weekdayOf, weekStart, type Day } from '@frog/core';
import { useState } from 'react';
import { View, type ViewInstance } from 'react-native';
import { firstWeekday } from '@/lib/clock';
import { IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { openPopover, type Box, type PopoverOptions } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';

const CELL = 40;

/** The days that things are moved to most of the time. */
export function nearDays(today: Day): { label: string; hint: string; day: Day }[] {
  const tomorrow = addDays(today, 1);
  const monday = addDays(weekStart(today, 1), 7);
  return [
    { label: 'Today', hint: DAY_NAMES[weekdayOf(today)]!, day: today },
    { label: 'Tomorrow', hint: DAY_NAMES[weekdayOf(tomorrow)]!, day: tomorrow },
    ...(monday === tomorrow ? [] : [{ label: 'Next week', hint: dayLabel(monday, today), day: monday }]),
  ];
}

/** One month to choose a day from. */
function Calendar({ value, today, min, onPick }: { value: Day | null; today: Day; min?: Day; onPick: (day: Day) => void }) {
  const [month, setMonth] = useState(value ?? min ?? today);
  const first = firstWeekday();
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 10, marginBottom: 2 }}>
        <T bold size={17} style={{ flex: 1 }} aria-live="polite">
          {monthLabel(month)}
        </T>
        <IconButton icon="left" tip="Previous month" size={40} onPress={() => setMonth((m) => addMonths(m, -1))} />
        <IconButton icon="right" tip="Next month" size={40} onPress={() => setMonth((m) => addMonths(m, 1))} />
      </View>
      <View style={{ flexDirection: 'row' }} aria-hidden>
        {weekDays(today, first).map((d) => (
          <T key={d} size={13} center color={colors.muted} style={{ width: CELL, lineHeight: 24 }}>
            {DAY_NAMES[weekdayOf(d)]!.slice(0, 2)}
          </T>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: CELL * 7 }}>
        {monthDays(month, first).map((d) => {
          const chosen = d === value;
          return (
            <Press
              key={d}
              aria-label={longDay(d, today)}
              aria-selected={chosen}
              disabled={min !== undefined && d < min}
              onPress={() => onPick(d)}
              hover={{ backgroundColor: chosen ? colors.primary : '#eef4e9' }}
              style={{ width: CELL, height: CELL, borderRadius: CELL / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: chosen ? colors.primary : d === today ? colors.mint : 'transparent' }}>
              <T size={15} bold={chosen || d === today} color={chosen ? colors.white : sameMonth(d, month) ? colors.ink : '#9aaaa0'} selectable={false}>
                {Number(d.slice(8))}
              </T>
            </Press>
          );
        })}
      </View>
    </View>
  );
}

export interface PickDay {
  value: Day | null;
  today: Day;
  /** The first day that can be chosen. */
  min?: Day;
  /** A row for no day at all, such as "Someday". */
  none?: string;
  onPick: (day: Day | null) => void;
}

/** Asks for a day. Most of the time it is a near one, so these come first. */
export function pickDay(anchor: ViewInstance | Box, { value, today, min, none, onPick }: PickDay, options?: PopoverOptions): void {
  openPopover(
    anchor,
    (close) => {
      const pick = (day: Day | null) => {
        close();
        onPick(day);
      };
      const near = nearDays(today).filter((d) => !min || d.day >= min);
      const rows: [string, string, Day | null][] = near.map((d) => [d.label, d.hint, d.day]);
      if (none) rows.push([none, '', null]);
      return (
        <View style={{ padding: 10 }}>
          {rows.map(([label, hint, d]) => (
            <Press key={label} aria-label={label} onPress={() => pick(d)} hover={{ backgroundColor: '#f0f5ec' }} style={{ height: 40, borderRadius: 9, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <T bold={d === value} selectable={false} style={{ flex: 1 }}>
                {label}
              </T>
              <T size={14} color={colors.muted} selectable={false}>
                {hint}
              </T>
              {d === value ? <Icon name="check" size={18} color={colors.primary} /> : null}
            </Press>
          ))}
          <View style={{ height: 1, marginVertical: 8, marginHorizontal: 6, backgroundColor: '#e3e9e1' }} />
          <Calendar value={value} today={today} min={min} onPick={pick} />
        </View>
      );
    },
    { name: 'Choose a day', width: CELL * 7 + 22, ...options },
  );
}
