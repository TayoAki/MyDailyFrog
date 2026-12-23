import { dayOf, type Day } from '@frog/core';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

export interface Now {
  today: Day;
  /** Minutes since midnight. */
  minute: number;
}

const read = (): Now => {
  const now = new Date();
  return { today: dayOf(now), minute: now.getHours() * 60 + now.getMinutes() };
};

/** What day and time it is. Goes on by itself, also over midnight and after the app was in the background. */
export function useClock(): Now {
  const [now, setNow] = useState(read);
  useEffect(() => {
    const look = () => setNow((before) => (read().today === before.today && read().minute === before.minute ? before : read()));
    const timer = setInterval(look, 10_000);
    const back = AppState.addEventListener('change', look);
    return () => {
      clearInterval(timer);
      back.remove();
    };
  }, []);
  return now;
}
