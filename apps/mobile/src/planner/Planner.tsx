import { addDays, addMonths, colors, dateLabel, DAY_NAMES, dayLabel, daysBetween, fallsOn, isDay, LONG_DAYS, LONG_MONTHS, longDay, monthDay, monthDays, planBetween, progress, weekDays, weekdayOf, weekLabel, weekStart, type Day, type DayPlan, type Id, type PlanItem } from '@frog/core';
import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, RefreshControl, ScrollView, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { useLibrary } from '@/data/library';
import { refreshPlanner, usePlanner } from '@/data/planner';
import { firstWeekday } from '@/lib/clock';
import { useKeys, useTitle } from '@/lib/hooks';
import { useInsets } from '@/lib/insets';
import { DISMISS_KEYBOARD, useCovered } from '@/lib/keyboard';
import { useLayout } from '@/lib/layout';
import { PlanWithPip } from '@/panels/PlanWithPip';
import { Side, SIDE } from '@/panels/Side';
import { AccountButton } from '@/shelf/AccountButton';
import { BottomNav, LIST_END, Notice, TopBar } from '@/shelf/TopBar';
import { Behind } from '@/ui/Behind';
import { Button, IconButton, Spinner } from '@/ui/Button';
import { useFeet } from '@/ui/foot';
import { Icon } from '@/ui/Icon';
import { useOverlays } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { Segments } from '@/ui/Segments';
import { T } from '@/ui/Text';
import { pickDay } from './Calendar';
import { tellListed, tellWhere } from './changes';
import { DayView } from './DayView';
import { MonthView } from './MonthView';
import { findRow, placeOf } from './rows';
import { useClock } from './today';
import { WeekStrip } from './WeekStrip';
import { WeekView } from './WeekView';

type View_ = 'day' | 'week' | 'month';
const VIEWS: { value: View_; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];
/** The heading is a button. Screen readers only see the outer one of the two, so that has to be the heading. */
const H1 = { role: 'heading', 'aria-level': 1 } as const;
const isView = (v: string | undefined): v is View_ => VIEWS.some((o) => o.value === v);

/** Coming back to the planner shows what somebody chose last. */
let last: View_ = 'day';

/** What is shown, in large letters, and more exactly under it. */
function names(view: View_, day: Day, today: Day, short: boolean): { title: string; exact: string } {
  if (view === 'month') return { title: LONG_MONTHS[Number(day.slice(5, 7)) - 1]!, exact: day.slice(0, 4) };
  if (view === 'week') {
    const first = firstWeekday();
    const weeks = daysBetween(weekStart(today, first), weekStart(day, first)) / 7;
    const away = Math.abs(weeks);
    const title = weeks === 0 ? 'This week' : away === 1 ? (weeks > 0 ? 'Next week' : 'Last week') : weeks > 0 ? `In ${away} weeks` : `${away} weeks ago`;
    return { title, exact: weekLabel(day, first, today) };
  }
  if (Math.abs(daysBetween(today, day)) > 1) return { title: LONG_DAYS[weekdayOf(day)]!, exact: monthDay(day, today) };
  return { title: dayLabel(day, today), exact: short ? `${DAY_NAMES[weekdayOf(day)]}, ${dateLabel(day, today)}` : longDay(day, today) };
}

function sum(plan: DayPlan | undefined): string {
  if (!plan) return '';
  const { done, all } = progress(plan);
  return all ? (done === all ? 'all done' : `${done} of ${all} done`) : '';
}

export function Planner({ view: asked, day: wanted }: { view?: string; day?: string }) {
  const { width, height, size, compact } = useLayout();
  const insets = useInsets();
  const covered = useCovered();
  const feet = useFeet();
  const now = useClock();
  const { today } = now;
  const { items, loaded, offline, problem } = usePlanner();
  const opened = useLibrary((s) => s.opened);
  const focused = useIsFocused();
  const layered = useOverlays((s) => s.layers.length > 0);
  const [pip, setPip] = useState(false);
  const [pulling, setPulling] = useState(false);
  const list = useRef<ScrollViewInstance>(null);
  const body = useRef<ViewInstance>(null);
  const quick = useRef<{ focus: () => void }>(null);
  const jump = useRef<ViewInstance>(null);

  const view = isView(asked) ? asked : last;
  const day = wanted && isDay(wanted) ? wanted : today;
  const first = firstWeekday();

  // A panel beside it takes some of the width.
  const space = width - (pip && !compact ? SIDE + insets.right : 0);
  const tight = compact || space < 660;
  const edge = compact ? 20 + Math.max(insets.left, insets.right) : Math.max(tight ? 20 : 32, (space - 1200) / 2);
  const room = space - edge * 2;
  const columns = !tight && room >= 600;
  const narrow = room < 900;

  const show = useCallback((to: { view?: View_; day?: Day }) => {
    if (to.view) last = to.view;
    // Today is not written down, so that it is tomorrow after midnight.
    router.setParams({ ...(to.view ? { view: to.view } : null), ...('day' in to ? { day: to.day } : null) });
  }, []);
  /** Days that were asked for and are not drawn yet. Quick taps on an arrow arrive before that, and each of them counts. */
  const ahead = useRef<Day[]>([]);
  useEffect(() => {
    const at = ahead.current.lastIndexOf(day);
    ahead.current = at === -1 ? [] : ahead.current.slice(at + 1);
  }, [day]);
  const go = useCallback(
    (to: Day) => {
      ahead.current.push(to);
      show({ day: to === today ? undefined : to });
    },
    [show, today],
  );
  /** Goes on or back by so many days, weeks or months. */
  const turn = useCallback(
    (by: number, what: View_) => {
      const from = ahead.current.at(-1) ?? day;
      go(what === 'month' ? addMonths(from, by) : addDays(from, what === 'week' ? by * 7 : by));
    },
    [day, go],
  );
  const opening = useRef(0);
  /** Opens a day on its own. The way back leads to what is shown now, so pressing twice must not open it twice. */
  const open = useCallback((to: Day) => {
    if (Date.now() - opening.current < 700) return;
    opening.current = Date.now();
    router.push({ pathname: '/plan', params: { view: 'day', day: to } });
  }, []);
  const step = (by: 1 | -1) => turn(by, view);

  const [from, to] = useMemo(() => {
    const days = view === 'month' ? monthDays(day, first) : weekDays(day, first);
    return [days[0]!, days.at(-1)!];
  }, [view, day, first]);
  const plans = useMemo(() => planBetween(items.values(), from, to), [items, from, to]);

  // Another day starts at the top.
  useEffect(() => list.current?.scrollTo({ y: 0, animated: false }), [view, day]);
  const top = useRef({ body: 0, line: 0 });
  /** The day that can be seen, and how far down. */
  const seen = useRef<{ day: Day | null; bottom: number }>({ day: null, bottom: 0 });
  seen.current = { day: focused && view === 'day' ? day : null, bottom: height - Math.max(covered, insets.bottom + feet) };
  const bring = useCallback(async (id: Id) => {
    Keyboard.dismiss();
    const row = await findRow(id);
    if (!row || !body.current) return;
    const start = await placeOf(body.current);
    list.current?.scrollTo({ y: Math.max(0, top.current.body + row.y - start.y - 120), animated: true });
  }, []);
  const latest = useRef<Id>(null);
  const added = useCallback(
    async (item: PlanItem) => {
      const { id, date } = item;
      latest.current = id;
      const here = date && (view === 'day' ? fallsOn(item, day) : date >= from && date <= to);
      if (!here) return tellWhere(item, today, open);
      if (view !== 'day' || !list.current) return;
      const [row, frame] = await Promise.all([findRow(id), placeOf(list.current)]);
      const inSight = row && row.y >= frame.y && row.y + row.h <= Math.min(frame.y + frame.h, seen.current.bottom);
      // Somebody who types fast has added the next one by now.
      if (inSight || latest.current !== id) return;
      tellListed(item, () => (seen.current.day === day ? void bring(id) : open(day)));
    },
    [view, day, from, to, today, open, bring],
  );

  // On a phone, the keyboard would cover the line somebody types in. There is room to scroll once the keyboard is there.
  const [typing, setTyping] = useState(false);
  const lift = compact && typing;
  const keyboard = covered > 0;
  useEffect(() => {
    if (lift) list.current?.scrollTo({ y: Math.max(0, top.current.body + top.current.line - 12), animated: true });
  }, [lift, keyboard]);
  const closePip = useCallback(() => setPip(false), []);

  useKeys(
    (e, typing) => {
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'n' && view === 'day') quick.current?.focus();
      else if (key === 't') go(today);
      else if (key === 'arrowleft') step(-1);
      else if (key === 'arrowright') step(1);
      else if (key === 'd' || key === 'w' || key === 'm') show({ view: key === 'd' ? 'day' : key === 'w' ? 'week' : 'month' });
      else return;
      return true;
    },
    focused && !layered,
  );

  const { title, exact } = names(view, day, today, tight);
  useTitle(`${title} · Planner`);
  const under = [exact, view === 'day' ? sum(plans.get(day)) : ''].filter(Boolean).join(' · ');
  const oneRow = room >= 760;
  const isNow = view === 'month' ? day.slice(0, 7) === today.slice(0, 7) : view === 'week' ? today >= from && today <= to : day === today;

  const arrows = (
    <View style={{ flexDirection: 'row' }}>
      <IconButton icon="left" tip={`Previous ${view}`} size={44} iconSize={24} onPress={() => step(-1)} />
      <IconButton icon="right" tip={`Next ${view}`} size={44} iconSize={24} onPress={() => step(1)} />
    </View>
  );
  const back = isNow ? null : <Button label="Today" height={46} onPress={() => go(today)} style={{ paddingHorizontal: 17 }} />;
  const views = <Segments name="What to show" value={view} options={VIEWS} onChange={(v) => show({ view: v })} style={oneRow ? { width: 264 } : { flex: 1, maxWidth: 420 }} />;
  const head = (
    <View style={{ paddingTop: tight ? 16 : 26, paddingBottom: tight ? 16 : 22, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View {...H1} style={{ flexShrink: 1 }}>
          <Press
            ref={jump}
            aria-label={`${title}${under ? `, ${under}` : ''}. Choose another day`}
            onPress={() => pickDay(jump.current!, { value: day, today, onPick: (d) => go(d ?? today) })}
            hover={{ opacity: 0.75 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tight ? 5 : 9 }}>
              <T font="serif" bold size={tight ? Math.min(31, (room - 116) / 5.9) : size === 'wide' ? 48 : 40} line={tight ? 38 : size === 'wide' ? 58 : 48} numberOfLines={1} selectable={false} style={{ flexShrink: 1 }}>
                {title}
              </T>
              <Icon name="down" size={tight ? 20 : 26} color={colors.muted} />
            </View>
            {under ? (
              <T size={tight ? 15 : 18} line={tight ? 21 : 26} color={colors.muted} selectable={false}>
                {under}
              </T>
            ) : null}
          </Press>
        </View>
        <View style={{ flex: 1 }} />
        {oneRow ? back : null}
        {arrows}
        {oneRow ? views : null}
      </View>
      {oneRow ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          {views}
          {back}
        </View>
      )}
    </View>
  );

  const strip = <WeekStrip day={day} today={today} plans={plans} tight={tight} onDay={go} onTurn={turn} />;
  const content = !loaded && !offline && !problem ? (
    <Spinner label={opened ? 'Opening your planner…' : undefined} />
  ) : view === 'day' ? (
    <View ref={body} onLayout={(e) => (top.current.body = e.nativeEvent.layout.y)}>
      <DayView key={day} items={items} day={day} now={now} tight={tight} columns={columns} narrow={narrow} onAdded={added} quick={quick} strip={strip} onLine={(y) => (top.current.line = y)} onTyping={setTyping} />
    </View>
  ) : view === 'week' ? (
    <WeekView plans={plans} day={day} today={today} tight={tight} narrow={narrow} onOpen={open} onAdded={added} />
  ) : (
    <MonthView plans={plans} day={day} today={today} tight={tight} narrow={narrow} onOpen={open} onAdded={added} onDay={go} />
  );

  const panel = pip ? (
    <Side onClose={closePip}>
      <PlanWithPip
        onClose={closePip}
        onShow={(d) => {
          if (compact) closePip();
          show({ view: 'day', day: d ?? undefined });
        }}
      />
    </Side>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.shelf }}>
      <Behind hidden={pip && compact}>
        <TopBar at="planner">
          {compact ? (
            <Press tip="Plan with Pip" onPress={() => setPip(true)} hover={{ backgroundColor: '#0f4030' }} style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}>
              <Icon name="sparkle" size={21} color={colors.white} />
            </Press>
          ) : (
            <Button kind="primary" icon="sparkle" label="Plan with Pip" aria-expanded={pip} onPress={() => setPip(!pip)} />
          )}
          <AccountButton size={compact ? 40 : 48} gap={compact ? 0 : 4} />
        </TopBar>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ flex: 1 }}>
            <ScrollView
              ref={list}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingHorizontal: edge, paddingBottom: Math.max(LIST_END, covered) }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={DISMISS_KEYBOARD}
              refreshControl={
                <RefreshControl
                  refreshing={pulling}
                  onRefresh={() => {
                    setPulling(true);
                    void Promise.all([refreshPlanner('cloud'), refreshPlanner('own')]).finally(() => setPulling(false));
                  }}
                />
              }>
              {head}
              {content}
            </ScrollView>
            {problem ? <Notice icon="warning">{problem}</Notice> : offline ? <Notice icon="cloud">You are offline. Changes are sent later.</Notice> : null}
          </View>
          {compact ? null : panel}
        </View>
        <BottomNav at="planner" />
      </Behind>
      {compact ? panel : null}
    </View>
  );
}
