/**
 * In a browser every kind of scrolling would put the on-screen keyboard away, also when a list only makes room
 * for a longer question, and typing would stop in the middle of a word.
 */
export const DISMISS_KEYBOARD: 'on-drag' | 'none' = 'none';

/** Browsers make room for the keyboard themselves. */
export function useCovered(): number {
  return 0;
}
