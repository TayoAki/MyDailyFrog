import { colors, DAY_NAMES, longDay, progress, weekDays, weekdayOf, type Day, type DayPlan } from '@frog/core';
import { useMemo } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector, PointerType } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { firstWeekday } from '@/lib/clock';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';

/** How full a day is, in words. */
export function fullness(plan: DayPlan | undefined): string {
  if (!plan) return 'nothing planned';
  const { done, all } = progress(plan);
  const dates = plan.timed.filter((e) => !e.item.check).length;
  const parts = [all ? `${all} to do${done ? `, ${done} done` : ''}` : '', dates ? `${dates} ${dates === 1 ? 'appointment' : 'appointments'}` : ''].filter(Boolean);
  return parts.join(', ') || 'nothing planned';
}

/** The week around a day. Swiping goes to the next one. */
export function WeekStrip({ day, today, plans, tight, onDay, onTurn }: { day: Day; today: Day; plans: Map<Day, DayPlan>; tight: boolean; onDay: (day: Day) => void; onTurn: (by: number, what: 'week') => void }) {
  const swipe = useMemo(() => {
    const go = (weeks: number) => onTurn(weeks, 'week');
    return Gesture.Pan()
      .activeOffsetX([-22, 22])
      .failOffsetY([-14, 14])
      .onEnd((e) => {
        if (e.pointerType !== PointerType.MOUSE && Math.abs(e.translationX) > 44) scheduleOnRN(go, e.translationX < 0 ? 1 : -1);
      });
  }, [onTurn]);
  return (
    <GestureDetector gesture={swipe}>
      <View style={{ flexDirection: 'row', gap: tight ? 2 : 8, backgroundColor: colors.white, borderWidth: 1, borderColor: '#dfe7dc', borderRadius: 18, padding: tight ? 5 : 7 }}>
        {weekDays(day, firstWeekday()).map((d) => {
          const chosen = d === day;
          const plan = plans.get(d);
          const { done, all } = plan ? progress(plan) : { done: 0, all: 0 };
          const some = plan ? Math.min(3, all + plan.timed.filter((e) => !e.item.check).length) : 0;
          const color = chosen ? colors.white : d === today ? colors.primary : colors.ink;
          return (
            <Press
              key={d}
              aria-label={`${longDay(d, today)}, ${fullness(plan)}`}
              aria-selected={chosen}
              onPress={() => onDay(d)}
              hover={chosen ? null : { backgroundColor: '#eef4e9' }}
              style={{ flex: 1, alignItems: 'center', paddingTop: tight ? 7 : 9, paddingBottom: 8, borderRadius: 13, backgroundColor: chosen ? colors.primary : d === today ? colors.mint : 'transparent' }}>
              <T size={13} line={17} color={chosen ? '#cfe6c1' : colors.muted} selectable={false}>
                {DAY_NAMES[weekdayOf(d)]}
              </T>
              <T bold size={tight ? 18 : 20} line={tight ? 25 : 28} color={color} selectable={false}>
                {Number(d.slice(8))}
              </T>
              <View style={{ flexDirection: 'row', gap: 3, height: 5, marginTop: 2 }}>
                {Array.from({ length: some }, (_, i) => (
                  <View key={i} style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: chosen ? '#b8dba3' : all > 0 && done === all ? '#c3d3c3' : '#7fae8b' }} />
                ))}
              </View>
            </Press>
          );
        })}
      </View>
    </GestureDetector>
  );
}
