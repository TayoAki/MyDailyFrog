import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { useOverlays } from './overlay';

/** So much of the lower edge do the bars of the open screen take. */
export const useFeet = (): number => useOverlays((s) => s.feet.reduce((sum, f) => sum + f.height, 0));

/** For a bar at the lower edge of a screen. While that screen is open, messages stay above it. */
export function useFoot(height: number): void {
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const foot = { height };
    useOverlays.setState((s) => ({ feet: [...s.feet, foot] }));
    return () => useOverlays.setState((s) => ({ feet: s.feet.filter((f) => f !== foot) }));
  }, [focused, height]);
}
