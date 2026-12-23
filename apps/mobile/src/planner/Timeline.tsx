import { clockLabel, colors, spanLabel, timeBoxes, type Day, type PlanEntry, type TimeBox } from '@frog/core';
import { useMemo, useRef, useState } from 'react';
import { View, type ViewInstance } from 'react-native';
import { editPlan } from '@/dialogs/PlanItem';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { entryLabel, FADED, Signs, Tick } from './Entry';
import { openEntryMenu } from './entryMenu';
import { useRow } from './rows';
import type { Now } from './today';

const HOUR = 56;
const TIMES = 58;
const TOP = 14;

const hourLabel = (hour: number): string => clockLabel((hour % 24) * 60).replace(':00', '');

function Block({ box, today }: { box: TimeBox; today: Day }) {
  const { entry, from, to, columns } = box;
  const { item, done } = entry;
  const row = useRow(item.id);
  const node = useRef<ViewInstance>(null);
  const height = ((to - from) / 60) * HOUR - 3;
  // Half an hour has room for one line.
  const flat = height < 42;
  const narrow = columns > 2;
  const look = item.frog ? { back: '#fbe3d3', edge: '#ec9465' } : item.check ? { back: colors.white, edge: '#8fb898' } : { back: colors.mint, edge: '#8fb898' };
  return (
    <View ref={row} style={{ flex: 1, flexDirection: 'row', borderRadius: 9, overflow: 'hidden', backgroundColor: look.back, borderWidth: 1, borderColor: item.check && !item.frog ? '#cfdccb' : look.back, opacity: done ? 0.72 : 1 }}>
      <View style={{ width: 4, backgroundColor: look.edge }} />
      {item.check ? (
        <View style={{ paddingLeft: 7, paddingTop: flat ? (height - 20) / 2 : 6 }}>
          <Tick entry={entry} today={today} size={18} />
        </View>
      ) : null}
      <Press ref={node} aria-label={entryLabel(entry, today)} onPress={() => editPlan(entry)} onLongPress={() => openEntryMenu(node.current!, entry, today, { align: 'start' })} hover={{ backgroundColor: 'rgba(16, 42, 32, 0.04)' }} style={{ flex: 1, paddingLeft: 8, paddingRight: 6, ...(flat ? { justifyContent: 'center' } : { paddingTop: 5 }) }}>
        {/* Without room next to the title, the time moves to a second line, which nobody sees. */}
        <View style={flat ? { height: 19, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 } : undefined}>
          <T bold size={14} line={19} numberOfLines={flat ? 1 : Math.max(1, Math.floor((height - 26) / 19))} color={done ? FADED : colors.ink} selectable={false} style={{ maxWidth: '100%', textDecorationLine: done ? 'line-through' : 'none' }}>
            {item.title}
          </T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <T size={13} line={19} color={done ? FADED : colors.muted} numberOfLines={1} selectable={false}>
              {flat ? clockLabel(item.minute!) : spanLabel(item.minute!, item.length)}
            </T>
            {flat || narrow ? null : <Signs entry={entry} size={13} />}
          </View>
        </View>
      </Press>
    </View>
  );
}

function Slot({ hour, onAdd }: { hour: number; onAdd: (minute: number) => void }) {
  const [over, setOver] = useState(false);
  return (
    <Press
      aria-label={`Add something at ${clockLabel(hour * 60)}`}
      // There are many of these. With a keyboard, the field above does the same.
      tabIndex={-1}
      onPress={() => onAdd(hour * 60)}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      style={{ position: 'absolute', left: TIMES, right: 0, top: 1, bottom: 0, justifyContent: 'center', paddingLeft: 13 }}>
      {over ? (
        <T size={14} color="#82938a" selectable={false}>
          + Add at {hourLabel(hour)}
        </T>
      ) : null}
    </Press>
  );
}

/** The hours of a day, with everything that has a time. */
export function Timeline({ timed, day, now, onAdd }: { timed: PlanEntry[]; day: Day; now: Now; onAdd: (minute: number) => void }) {
  const boxes = useMemo(() => timeBoxes(timed), [timed]);
  const current = day === now.today ? now.minute : null;
  const first = Math.min(7, ...boxes.map((b) => Math.floor(b.from / 60)), current === null ? 7 : Math.floor(current / 60));
  const last = Math.max(22, ...boxes.map((b) => Math.ceil(b.to / 60)), current === null ? 22 : Math.min(24, Math.floor(current / 60) + 1));
  const at = (minute: number) => TOP + (minute / 60 - first) * HOUR;
  return (
    <View style={{ paddingTop: TOP, paddingBottom: 12, paddingRight: 12 }}>
      {Array.from({ length: last - first }, (_, i) => first + i).map((hour) => (
        <View key={hour} style={{ height: HOUR }}>
          <View style={{ position: 'absolute', left: TIMES + 4, right: 0, top: 0, height: 1, backgroundColor: '#e8eee5' }} />
          <T size={13} color="#82938a" selectable={false} style={{ position: 'absolute', left: 0, width: TIMES - 9, top: -9, lineHeight: 18, textAlign: 'right' }}>
            {hourLabel(hour)}
          </T>
          <Slot hour={hour} onAdd={onAdd} />
        </View>
      ))}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: TIMES + 4, right: 12, top: 0, bottom: 0 }}>
        {boxes.map((box) => (
          <View key={`${box.entry.item.id}`} style={{ position: 'absolute', left: `${(box.column / box.columns) * 100}%`, width: `${100 / box.columns}%`, top: at(box.from) + 1, height: ((box.to - box.from) / 60) * HOUR - 1, paddingRight: box.column < box.columns - 1 ? 4 : 0, paddingBottom: 1 }}>
            <Block box={box} today={now.today} />
          </View>
        ))}
      </View>
      {current === null ? null : (
        <View pointerEvents="none" style={{ position: 'absolute', left: TIMES - 5, right: 0, top: at(current) - 5, height: 10, justifyContent: 'center' }}>
          <View style={{ height: 1.5, marginLeft: 5, backgroundColor: colors.record }} />
          <View style={{ position: 'absolute', left: 0, top: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.record }} />
        </View>
      )}
    </View>
  );
}
