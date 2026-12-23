import { dayOf, type LocalTime } from '@frog/core';
import { getCalendars } from 'expo-localization';

export const timezone = (): string => getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';

/** What the clock on this device shows. */
export function localTime(at = new Date()): LocalTime {
  return { day: dayOf(at), minute: at.getHours() * 60 + at.getMinutes(), timezone: timezone() };
}

/** The day a week starts with, 0 for Sunday. */
export const firstWeekday = (): number => (getCalendars()[0]?.firstWeekday ?? 1) - 1;
