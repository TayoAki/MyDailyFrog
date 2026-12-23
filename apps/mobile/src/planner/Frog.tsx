import { changeItem, colors, measure, PLAN_LIMITS, spanLabel, type Day, type DayPlan, type PlanEntry } from '@frog/core';
import { useRef, useState } from 'react';
import { View, type ViewInstance } from 'react-native';
import { addToPlan, changePlan, planNow } from '@/data/planner';
import { editPlan } from '@/dialogs/PlanItem';
import { useLive } from '@/lib/hooks';
import { IconButton, LinkButton } from '@/ui/Button';
import { Input } from '@/ui/Field';
import { openMenu } from '@/ui/Menu';
import { Pip } from '@/ui/Pip';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { entryLabel, Signs, Tick } from './Entry';
import { openEntryMenu } from './entryMenu';
import { useRow } from './rows';

/** The one thing that matters most, with the frog it is named after. */
export function Frog({ plan, day, today, others, tight }: { plan: DayPlan; day: Day; today: Day; /** What could become the frog. */ others: PlanEntry[]; tight: boolean }) {
  const { frog } = plan;
  return (
    <View style={{ backgroundColor: colors.mint, borderRadius: 22, paddingLeft: tight ? 18 : 26, paddingVertical: tight ? 16 : 22, flexDirection: 'row', alignItems: 'center', minHeight: tight ? 116 : 152, overflow: 'hidden' }}>
      <View style={{ flex: 1, paddingRight: tight ? 4 : 10 }}>
        <T heading={2} bold size={15} line={22} color={colors.primary}>
          {day === today ? 'Today’s frog' : 'Frog of the day'}
        </T>
        {frog ? <Named entry={frog} today={today} tight={tight} /> : <Unnamed day={day} today={today} others={others} tight={tight} />}
      </View>
      <Pip size={tight ? 84 : 116} style={{ marginRight: tight ? 8 : 16, opacity: frog || day >= today ? 1 : 0.55 }} />
    </View>
  );
}

function Named({ entry, today, tight }: { entry: PlanEntry; today: Day; tight: boolean }) {
  const more = useRef<ViewInstance>(null);
  const [room, setRoom] = useState(0);
  const { item, done } = entry;
  const row = useRow(item.id);
  const size = tight ? 21 : 27;
  // The letters get smaller before a long word breaks in the middle.
  const word = Math.max(...item.title.split(/\s+/).map((w) => measure(w, 'serif', size, 700))) + 1;
  const k = room ? Math.max(0.7, Math.min(1, room / word)) : 1;
  const menu = () => openEntryMenu(more.current!, entry, today, { align: 'start' });
  return (
    <>
      <View ref={row} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tight ? 12 : 15, marginTop: tight ? 7 : 9 }}>
        <View style={{ paddingTop: tight ? 1 : 3 }}>
          <Tick entry={entry} today={today} size={tight ? 26 : 30} />
        </View>
        <Press aria-label={entryLabel(entry, today)} onPress={() => editPlan(entry)} onLongPress={menu} onLayout={(e) => setRoom(e.nativeEvent.layout.width)} style={{ flex: 1 }}>
          <T font="serif" bold size={size * k} line={(tight ? 28 : 35) * k} selectable={false} style={done ? { textDecorationLine: 'line-through', textDecorationColor: 'rgba(23, 78, 57, 0.45)' } : null}>
            {item.title}
          </T>
        </Press>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: tight ? 4 : 6, marginLeft: tight ? 38 : 45, minHeight: 28 }}>
        <T size={15} line={21} color={colors.primary} style={{ flexShrink: 1 }}>
          {done ? 'Frog done. The rest is easy.' : item.minute === null ? 'Do this first.' : spanLabel(item.minute, item.length)}
        </T>
        <Signs entry={entry} color={colors.primary} />
        <IconButton ref={more} icon="more" tip={`Options for ${item.title}`} size={32} iconSize={19} aria-haspopup="menu" onPress={menu} />
      </View>
    </>
  );
}

function Unnamed({ day, today, others, tight }: { day: Day; today: Day; others: PlanEntry[]; tight: boolean }) {
  const [text, setText, typed] = useLive('');
  const list = useRef<ViewInstance>(null);
  const over = day < today;
  if (over) {
    return (
      <T font="serif" size={tight ? 20 : 24} line={tight ? 28 : 33} style={{ marginTop: 6 }}>
        This day had no frog.
      </T>
    );
  }
  const name = () => {
    const title = typed().trim();
    if (title) addToPlan({ title, frog: true }, day);
    setText('');
  };
  return (
    <>
      <T font="serif" bold size={tight ? 21 : 27} line={tight ? 28 : 35} style={{ marginTop: 5 }}>
        What matters most?
      </T>
      <T size={15} line={22} color={colors.primary} style={{ marginTop: 4, marginBottom: 12, maxWidth: 420 }}>
        Eat the frog: do the hardest thing first, and the rest of the day is easy.
      </T>
      <Input
        name="Name the frog of the day"
        placeholder={tight ? 'Your hardest task' : 'Your hardest or most important task'}
        value={text}
        onChangeText={setText}
        maxLength={PLAN_LIMITS.title}
        returnKeyType="done"
        onSubmitEditing={name}
        box={{ borderColor: '#b9d3a9', maxWidth: 420 }}
        after={
          text.trim() ? (
            <Press tip="Make it the frog" onPress={name} hover={{ backgroundColor: '#0f4030' }} style={{ height: 36, borderRadius: 10, paddingHorizontal: 14, marginRight: 6, backgroundColor: colors.primary, justifyContent: 'center' }}>
              <T bold size={15} color={colors.white} selectable={false}>
                Set
              </T>
            </Press>
          ) : null
        }
      />
      {others.length ? (
        <LinkButton
          ref={list}
          label="Or choose from your list"
          after="down"
          size={15}
          color={colors.primary}
          aria-haspopup="menu"
          onPress={() =>
            openMenu(
              list.current!,
              others.map(({ item }) => ({ label: item.title, run: () => void changePlan([changeItem(item, { frog: true, check: true, date: day }, planNow())]) })),
              { width: 300 },
            )
          }
          style={{ marginTop: 8 }}
        />
      ) : null}
    </>
  );
}
