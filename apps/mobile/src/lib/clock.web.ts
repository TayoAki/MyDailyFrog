import { dayOf, type LocalTime } from '@frog/core';

export const timezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';

export function localTime(at = new Date()): LocalTime {
  return { day: dayOf(at), minute: at.getHours() * 60 + at.getMinutes(), timezone: timezone() };
}

interface Week {
  /** 1 for Monday, 7 for Sunday. */
  firstDay: number;
}

/** Where the week starts with Sunday, for browsers that cannot say. */
const SUNDAY = /^(?:en|pt-BR|ja|ko|he|hi|bn|ta|te|mr|gu|th|zh-(?:TW|HK)|es-(?:MX|CO|PE|VE|GT|SV|HN|NI|PA|DO|PR)|fr-CA)$|-(?:US|CA|MX|BR|JP|KR|IL|IN|TW|HK|PH|SG|ZA|TH|CO|PE|VE)$/;

export function firstWeekday(): number {
  const { language } = navigator;
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => Week; weekInfo?: Week };
    const week = locale.getWeekInfo?.() ?? locale.weekInfo;
    if (week) return week.firstDay % 7;
  } catch {
    // An unknown language.
  }
  return SUNDAY.test(language) ? 0 : 1;
}
