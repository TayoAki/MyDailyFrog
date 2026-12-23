import { colors, dayLabel, planRepeatLabel, spanLabel, type Day, type PlanEntry } from '@frog/core';
import { useRef, useState } from 'react';
import { View, type ViewInstance } from 'react-native';
import { tick } from '@/data/planner';
import { editPlan } from '@/dialogs/PlanItem';
import { IconButton } from '@/ui/Button';
import { Icon, type IconName } from '@/ui/Icon';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { openEntryMenu } from './entryMenu';
import { useRow } from './rows';

export const FADED = '#87968d';
const HAIR = '#ebf0e8';

/** The box to tick something off with. */
export function Tick({ entry, today, size = 22 }: { entry: PlanEntry; today: Day; size?: number }) {
  const { item, done } = entry;
  return (
    <Press
      role="checkbox"
      aria-checked={done}
      aria-label={item.title}
      hitSlop={size > 24 ? 6 : 11}
      onPress={() => tick(entry, !done, today)}
      hover={{ borderColor: colors.primary }}
      style={{ width: size, height: size, borderRadius: size * 0.32, borderWidth: size > 24 ? 2 : 1.5, borderColor: done ? colors.primary : '#9aaaa0', backgroundColor: done ? colors.primary : colors.white, alignItems: 'center', justifyContent: 'center' }}>
      {done ? <Icon name="check" size={size * 0.74} color={colors.white} weight={2.2} /> : null}
    </Press>
  );
}

/** What else there is to know about something, in a few small signs. `frog` marks the frog of a day where nothing else does. */
export function Signs({ entry: { item }, color = colors.muted, size = 15, frog }: { entry: PlanEntry; color?: string; size?: number; frog?: boolean }) {
  const signs: IconName[] = [];
  if (frog && item.frog) signs.push('frog');
  if (item.repeat) signs.push('repeat');
  if (item.note) signs.push('document');
  if (item.notebookId) signs.push('book');
  if (item.remind !== null) signs.push('bell');
  if (!signs.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} aria-hidden>
      {signs.map((name) => (
        <Icon key={name} name={name} size={size} color={color} weight={1.4} />
      ))}
    </View>
  );
}

/** Everything about something in words, for screen readers. */
export function entryLabel({ item, day }: PlanEntry, today: Day): string {
  return [
    `Edit ${item.title}`,
    item.minute === null ? '' : spanLabel(item.minute, item.length),
    item.repeat && item.date ? planRepeatLabel(item.repeat, item.date, today) : day && day < today ? dayLabel(day, today) : '',
    item.note ? 'has a note' : '',
  ]
    .filter(Boolean)
    .join(', ');
}

export interface EntryProps {
  entry: PlanEntry;
  today: Day;
  /** Says for which day it was planned. */
  dated?: boolean;
  /** Leaves a column for the time in front of everything. */
  timed?: boolean;
  first?: boolean;
  /** The list it stands in, so that it can move to the top of it. */
  list?: PlanEntry[];
}

/** Something to do, as a line in a list. */
export function Entry({ entry, today, dated, timed, first, list }: EntryProps) {
  const { item, day, done } = entry;
  const row = useRow(item.id);
  const more = useRef<ViewInstance>(null);
  const [over, setOver] = useState(false);
  const menu = () => openEntryMenu(more.current!, entry, today, { list });
  const [from, to] = item.minute === null ? [] : spanLabel(item.minute, item.length).split(' – ');
  const when = item.minute === null ? null : timed ? to && `until ${to}` : spanLabel(item.minute, item.length);
  const details = [dated && day ? dayLabel(day, today) : null, when].filter(Boolean).join(' · ');
  const signs = <Signs entry={entry} frog color={done ? '#a9b6ae' : '#82938a'} />;
  return (
    <View ref={row} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} style={{ flexDirection: 'row', alignItems: 'flex-start', paddingLeft: 16, paddingRight: 6, borderTopWidth: first ? 0 : 1, borderColor: HAIR, backgroundColor: over ? '#fafcf8' : 'transparent' }}>
      {timed ? (
        <View style={{ width: 70, paddingTop: 13 }} aria-hidden>
          <T bold size={14} line={22} color={done ? FADED : colors.ink} numberOfLines={1}>
            {to && !/M$/.test(from!) ? `${from} ${to.slice(-2)}` : from}
          </T>
        </View>
      ) : null}
      {item.check ? (
        <View style={{ paddingTop: 13, paddingRight: 12 }}>
          <Tick entry={entry} today={today} />
        </View>
      ) : timed ? (
        <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, marginVertical: 11, marginRight: 12, backgroundColor: item.frog ? '#ec9465' : '#9cc3a4' }} />
      ) : (
        <View style={{ width: 22, height: 48, marginRight: 12, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#8fb898' }} />
        </View>
      )}
      <Press aria-label={entryLabel(entry, today)} onPress={() => editPlan(entry)} onLongPress={menu} style={{ flex: 1, minHeight: 48, justifyContent: 'center', paddingVertical: 12 }}>
        <View style={{ flexDirection: 'row', gap: 9 }}>
          <T line={23} color={done ? FADED : colors.ink} selectable={false} style={{ flexShrink: 1, textDecorationLine: done ? 'line-through' : 'none' }}>
            {item.title}
          </T>
          {details ? null : <View style={{ height: 24, justifyContent: 'center' }}>{signs}</View>}
        </View>
        {details ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 20 }}>
            <T size={14} line={20} color={done ? FADED : colors.muted} selectable={false}>
              {details}
            </T>
            {signs}
          </View>
        ) : null}
      </Press>
      <IconButton ref={more} icon="more" tip={`Options for ${item.title}`} size={40} iconSize={19} color={over ? colors.ink : '#a5b3ab'} aria-haspopup="menu" onPress={menu} style={{ marginTop: 4 }} />
    </View>
  );
}
