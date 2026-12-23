import { useEffect, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions, type KeyboardEvent, type KeyboardMetrics } from 'react-native';

/** Dragging a list puts the on-screen keyboard away. */
export const DISMISS_KEYBOARD: 'on-drag' | 'none' = 'on-drag';

const [SHOW, HIDE] = Platform.OS === 'ios' ? (['keyboardWillShow', 'keyboardWillHide'] as const) : (['keyboardDidShow', 'keyboardDidHide'] as const);

/**
 * How much of the window, from its lower edge, is under the on-screen keyboard. Nothing moves out of its way by itself,
 * so whatever reaches down to that edge and has a text field in it keeps this much free.
 */
export function useCovered(): number {
  const { height } = useWindowDimensions();
  const [keyboard, setKeyboard] = useState<KeyboardMetrics | null>(() => Keyboard.metrics() ?? null);
  useEffect(() => {
    const to = (now: (e: KeyboardEvent) => KeyboardMetrics | null) => (e: KeyboardEvent) => {
      Keyboard.scheduleLayoutAnimation(e);
      setKeyboard(now(e));
    };
    const shown = Keyboard.addListener(SHOW, to((e) => e.endCoordinates));
    const hidden = Keyboard.addListener(HIDE, to(() => null));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  if (!keyboard || keyboard.height <= 0) return 0;
  // With "Prefer Cross-Fade Transitions", iOS only says how tall the keyboard is.
  return keyboard.screenY > 0 ? Math.max(0, height - keyboard.screenY) : keyboard.height;
}
