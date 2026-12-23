import { Platform } from 'react-native';

/**
 * Dragging a list puts the on-screen keyboard away. In a browser every kind of scrolling would do that,
 * also when a list only makes room for a longer question, and typing would stop in the middle of a word.
 */
export const DISMISS_KEYBOARD = Platform.OS === 'web' ? 'none' : 'on-drag';
