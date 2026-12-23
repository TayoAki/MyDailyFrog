import { colors, dayLabel, planRepeatLabel, spanLabel, type Day, type PlanDraft, type PlanDraftItem } from '@frog/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { acceptPlan, usePlanner } from '@/data/planner';
import { allowReminders } from '@/lib/reminders';
import { useClock } from '@/planner/today';
import { Button, LinkButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { toast } from '@/ui/overlay';
import { T } from '@/ui/Text';

/** So many things are shown before somebody asks for the rest. */
const SHOWN = 14;

interface Group {
  label: string;
  items: PlanDraftItem[];
}

const place = (i: PlanDraftItem): number => (i.frog ? -1 : (i.minute ?? 1440));

/** By day, and in the order of the day. */
function groups(items: PlanDraftItem[], today: Day): Group[] {
  const out = new Map<string, PlanDraftItem[]>();
  for (const item of [...items].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || place(a) - place(b))) {
    const label = !item.date ? 'Someday' : item.repeat ? planRepeatLabel(item.repeat, item.date, today) : dayLabel(item.date, today);
    out.set(label, [...(out.get(label) ?? []), item]);
  }
  return [...out].map(([label, list]) => ({ label, items: list }));
}

function Line({ item, was }: { item: PlanDraftItem; was: string | null }) {
  const details = [item.minute === null ? null : spanLabel(item.minute, item.length), was].filter(Boolean).join(' · ');
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ width: 18, height: 23, alignItems: 'center', justifyContent: 'center' }}>
        {item.frog ? <Icon name="frog" size={18} color={colors.primary} /> : item.check ? <View style={{ width: 14, height: 14, borderRadius: 4.5, borderWidth: 1.5, borderColor: '#9aaaa0' }} /> : <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#8fb898' }} />}
      </View>
      <View style={{ flex: 1 }}>
        <T bold={item.frog} line={23}>
          {item.title}
        </T>
        {details ? (
          <T size={14} line={20} color={colors.muted}>
            {details}
          </T>
        ) : null}
      </View>
    </View>
  );
}

/** What Pip suggests for the planner. Nothing is planned before somebody adds it. */
export function PlanCard({ plan, added, isAdded, onAdded, onShow }: { plan: PlanDraft; added: boolean; /** Also knows what is not drawn yet. */ isAdded: () => boolean; onAdded: (added: boolean) => void; onShow: (day: Day | null) => void }) {
  const { today } = useClock();
  const known = usePlanner((s) => s.items);
  const [all, setAll] = useState(false);
  const { items } = plan;
  const list = useMemo(() => groups(items, today), [items, today]);
  const first = items.reduce<Day | null>((a, { date }) => (date && (!a || date < a) ? date : a), null);
  let room = all || items.length <= SHOWN + 2 ? Infinity : SHOWN;

  const add = () => {
    if (isAdded()) return;
    const undo = acceptPlan(plan);
    onAdded(true);
    toast(items.length === 1 ? `“${items[0]!.title}” is in your planner.` : `${items.length} things are in your planner.`, {
      action: {
        label: 'Undo',
        run: () => {
          undo();
          onAdded(false);
        },
      },
    });
    if (items.some((i) => i.minute !== null)) void allowReminders();
  };

  return (
    <View style={{ gap: 15 }}>
      <View style={{ borderWidth: 1, borderColor: '#d8e1d5', borderRadius: 14, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 15, gap: 14 }}>
        <T heading={3} bold size={17} line={24}>
          {plan.title}
        </T>
        {list.map((g) => {
          const shown = g.items.slice(0, room);
          room -= shown.length;
          if (!shown.length) return null;
          return (
            <View key={g.label} style={{ gap: 7 }}>
              <T bold size={14} color={colors.muted}>
                {g.label}
              </T>
              {shown.map((item, i) => {
                const before = item.id && !added ? known.get(item.id)?.date : null;
                return <Line key={i} item={item} was={before && before !== item.date ? `was ${dayLabel(before, today)}` : null} />;
              })}
            </View>
          );
        })}
        {room < Infinity ? <LinkButton label={`Show all ${items.length}`} color={colors.muted} onPress={() => setAll(true)} /> : null}
      </View>
      {added ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginLeft: 10, height: 36 }}>
          <View role="status" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="check" size={20} color={colors.primary} />
            <T bold>In your planner</T>
          </View>
          <LinkButton label="Show" color={colors.muted} onPress={() => onShow(first)} style={{ alignSelf: 'center' }} />
        </View>
      ) : (
        <Button kind="primary" icon="calendar" label="Add to planner" onPress={add} style={{ alignSelf: 'flex-start', marginLeft: 5 }} />
      )}
    </View>
  );
}
