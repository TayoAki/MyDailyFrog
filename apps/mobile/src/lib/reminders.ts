import { nextReminders, reminderLabel } from '@frog/core';
import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { usePlanner } from '@/data/planner';
import { useSession } from '@/data/session';
import { allowNotifications } from './notifications';

/** What to know about reminders on this device, next to where somebody sets one. */
export interface ReminderNote {
  text: string;
  action?: { label: string; run: () => Promise<unknown> };
}

const CHANNEL = 'plan';
const NAME = 'plan:';
/** An iPhone keeps 64 for each app. The ones after that follow when somebody opens the app again. */
const MOST = 60;
const DAYS = 30;

const channel = async () => {
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Reminders from your planner', importance: Notifications.AndroidImportance.HIGH });
};

let timer: ReturnType<typeof setTimeout> | null = null;
let work: Promise<void> = Promise.resolve();
/** Android forgets what it was told when the right to be on time changes, so each start of the app tells it everything again. */
let told = false;

/** Tells the system about the next reminders, so that they come while the app is closed. */
async function arrange(): Promise<void> {
  const { phase } = useSession.getState();
  const { items, loaded } = usePlanner.getState();
  if (phase === 'starting' || (phase === 'in' && !loaded)) return;
  const wanted = new Map((phase === 'in' ? nextReminders(items.values(), Date.now(), DAYS, MOST) : []).map((r) => [`${NAME}${r.item.id}:${r.at}`, { ...r, title: r.item.title, body: reminderLabel(r) }]));
  const known = new Set<string>();
  for (const { identifier, content } of await Notifications.getAllScheduledNotificationsAsync()) {
    if (!identifier.startsWith(NAME)) continue;
    const now = wanted.get(identifier);
    if (now && now.title === content.title && now.body === content.body && told) known.add(identifier);
    else await Notifications.cancelScheduledNotificationAsync(identifier);
  }
  if (!wanted.size || !(await Notifications.getPermissionsAsync()).granted) return;
  await channel();
  for (const [identifier, { title, body, day, at }] of wanted) {
    if (known.has(identifier)) continue;
    await Notifications.scheduleNotificationAsync({ identifier, content: { title, body, sound: true, data: { plan: day } }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL } });
  }
  told = true;
}

function soon(ms = 1000): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    work = work.then(arrange).catch((error) => console.warn('Could not set reminders:', error));
  }, ms);
}

export function startReminders(): void {
  usePlanner.subscribe((now, before) => {
    if (now.items !== before.items || now.loaded !== before.loaded) soon();
  });
  useSession.subscribe((now, before) => {
    if (now.phase !== before.phase) soon();
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'active') soon();
  });
}

/** Asks whether this phone may remind somebody. Only the first time, when they have just planned something with a time. */
export async function allowReminders(): Promise<void> {
  if ((await Notifications.getPermissionsAsync()).status !== 'undetermined') return;
  await channel();
  if (await allowNotifications()) soon(0);
}

async function look(): Promise<ReminderNote | null> {
  const { granted, status } = await Notifications.getPermissionsAsync();
  if (!granted) {
    if (status === 'undetermined') return null;
    return { text: 'Notifications are off for My Daily Frog, so this phone cannot remind you.', action: { label: 'Open settings', run: () => Linking.openSettings() } };
  }
  if (Platform.OS !== 'android') return null;
  const exact = await Notifications.getExactAlarmPermissionsAsync();
  if (exact.granted || !exact.canAskAgain) return null;
  return {
    text: 'Android may show reminders a few minutes late to save power.',
    action: {
      label: 'Always on time',
      run: async () => {
        if (!(await Notifications.requestExactAlarmPermissionsAsync()).granted) return;
        told = false;
        soon(0);
      },
    },
  };
}

export function useReminderNote(): ReminderNote | null {
  const [note, setNote] = useState<ReminderNote | null>(null);
  useEffect(() => {
    let here = true;
    const update = () =>
      void look().then(
        (now) => here && setNote(now),
        () => {},
      );
    update();
    // The settings are in another app.
    const back = AppState.addEventListener('change', (state) => state === 'active' && update());
    return () => {
      here = false;
      back.remove();
    };
  }, []);
  return note;
}
