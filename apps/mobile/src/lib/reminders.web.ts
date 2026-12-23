import { nextReminders, reminderLabel } from '@frog/core';
import { useState } from 'react';
import { usePlanner } from '@/data/planner';
import { toast } from '@/ui/overlay';
import { openPlan } from './open';

export interface ReminderNote {
  text: string;
  action?: { label: string; run: () => Promise<unknown> };
}

/** Somebody who comes back to the tab hears about what they have just missed, but not about the whole morning. */
const LATE = 15 * 60_000;
const can = 'Notification' in window;
let seen = Date.now();

/** A browser cannot be told about a moment in advance, so this looks at the clock. */
function look(): void {
  const { items, loaded } = usePlanner.getState();
  const visible = document.visibilityState === 'visible';
  const outside = can && Notification.permission === 'granted' && !document.hasFocus();
  if (!loaded || (!visible && !outside)) return;
  const now = Date.now();
  const due = nextReminders(items.values(), Math.max(seen, now - LATE), 1, 20).filter((r) => r.at <= now);
  seen = now;
  for (const r of due) {
    const show = () => openPlan(r.day);
    if (outside) {
      try {
        const note = new Notification(r.item.title, { body: reminderLabel(r), tag: `plan:${r.item.id}:${r.at}`, icon: '/favicon.ico' });
        note.onclick = () => (window.focus(), show(), note.close());
      } catch {
        // Chrome on Android does not let pages do this.
      }
    }
    if (visible) toast(`${r.item.title}: ${reminderLabel(r)}`, { stay: true, action: { label: 'Show', run: show } });
  }
}

export function startReminders(): void {
  setInterval(look, 15_000);
  document.addEventListener('visibilitychange', look);
}

/** Inside the tab a reminder needs no permission. */
export const allowReminders = async (): Promise<void> => {};

export function useReminderNote(): ReminderNote | null {
  const [may, setMay] = useState(can ? Notification.permission : 'denied');
  return {
    text: 'This browser can only remind you while My Daily Frog is open in a tab.',
    ...(may === 'default' ? { action: { label: 'Remind me outside the tab too', run: async () => setMay(await Notification.requestPermission()) } } : null),
  };
}
