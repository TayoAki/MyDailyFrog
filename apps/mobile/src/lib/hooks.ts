import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

/** The time, renewed every minute, for labels such as "5m ago". */
export function useNow(every = 60_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

/** The value once it has not changed for a moment. */
export function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Names the tab of the browser while a screen is in front. */
export function useTitle(title: string): void {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'web') return;
      document.title = title;
      return () => {
        // The next screen may have set its own already.
        if (document.title === title) document.title = 'My Daily Frog';
      };
    }, [title]),
  );
}

export const isMac = Platform.OS === 'web' && /Mac|iP(hone|ad|od)/.test(navigator.platform);

/** Keyboard shortcuts in a browser. The handler returns true when it used the key. */
export function useKeys(onKey: (e: KeyboardEvent, typing: boolean) => boolean | void, active = true): void {
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || !active) return;
    const listen = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      const typing = Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));
      if (latest.current(e, typing)) e.preventDefault();
    };
    // Text fields keep their key events to themselves, so this listens on the way down to them.
    document.addEventListener('keydown', listen, true);
    return () => document.removeEventListener('keydown', listen, true);
  }, [active]);
}
