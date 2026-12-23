import type { ReactNode } from 'react';
import type { ViewInstance } from 'react-native';
import { create } from 'zustand';
import type { IconName } from './Icon';

/** Dialogs, menus and messages all live in one list above the screens, so they stack in the order they were opened. */
export interface Layer {
  id: number;
  kind: 'dialog' | 'menu';
  /** Where a menu points at, in window coordinates. */
  anchor?: Box;
  align?: 'start' | 'end';
  width?: number;
  name?: string;
  content: (close: () => void) => ReactNode;
  onClose?: () => void;
  /** Escape and a press outside do nothing, for example while something is being deleted. */
  locked?: boolean;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Toast {
  id: number;
  /** Stays the same when a message takes the place of another one, so that only the words change. */
  key: number;
  text: string;
  tone: 'info' | 'error';
  action?: { label: string; run: () => void };
  topic?: string;
}

export const useOverlays = create<{ layers: Layer[]; toasts: Toast[]; /** The bars at the lower edge, see `foot.ts`. */ feet: { height: number }[] }>(() => ({ layers: [], toasts: [], feet: [] }));

let last = 0;

export function closeLayer(id: number): void {
  const layer = useOverlays.getState().layers.find((l) => l.id === id);
  if (!layer) return;
  useOverlays.setState((s) => ({ layers: s.layers.filter((l) => l.id !== id) }));
  layer.onClose?.();
}

export function closeAll(): void {
  for (const l of [...useOverlays.getState().layers].reverse()) closeLayer(l.id);
}

export function lockLayer(id: number, locked: boolean): void {
  useOverlays.setState((s) => ({ layers: s.layers.map((l) => (l.id === id ? { ...l, locked } : l)) }));
}

export function openDialog(content: Layer['content'], onClose?: () => void): () => void {
  const id = ++last;
  useOverlays.setState((s) => ({ layers: [...s.layers.filter((l) => l.kind !== 'menu'), { id, kind: 'dialog', content, onClose }] }));
  return () => closeLayer(id);
}

export type MenuItem =
  | { label: string; icon?: IconName; hint?: string; detail?: string; checked?: boolean; danger?: boolean; disabled?: boolean; /** Shows a pen line of this thickness. */ line?: number; run: () => void }
  | { heading: string }
  | 'divider';

export interface PopoverOptions {
  /** What it is for, for screen readers. A menu needs none. */
  name?: string;
  align?: 'start' | 'end';
  width?: number;
  onClose?: () => void;
}

export interface MenuOptions extends PopoverOptions {
  /** A long menu opens at this row instead of the checked one. */
  near?: number;
}

export function openPopover(anchor: ViewInstance | Box, content: Layer['content'], options: PopoverOptions = {}): () => void {
  const id = ++last;
  const show = (box: Box) => useOverlays.setState((s) => ({ layers: [...s.layers.filter((l) => l.kind !== 'menu'), { id, kind: 'menu', anchor: box, content, ...options }] }));
  if ('measureInWindow' in anchor) anchor.measureInWindow((x, y, w, h) => show({ x, y, w, h }));
  else show(anchor);
  return () => closeLayer(id);
}

/** With `stay` it waits until somebody has seen it. It takes the place of an older one with the same `topic`. */
export function toast(text: string, options: { tone?: Toast['tone']; action?: Toast['action']; topic?: string; stay?: boolean } = {}): void {
  const { tone = 'info', action, topic } = options;
  const id = ++last;
  useOverlays.setState(({ toasts }) => {
    const old = topic ? toasts.find((t) => t.topic === topic) : undefined;
    const now: Toast = { id, key: old?.key ?? id, text, tone, action, topic };
    return { toasts: old ? toasts.map((t) => (t === old ? now : t)) : [...toasts.filter((t) => t.text !== text).slice(-2), now] };
  });
  if (!options.stay) setTimeout(() => hideToast(id), options.action || options.tone === 'error' ? 7000 : 4000);
}

export function hideToast(id: number): void {
  useOverlays.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

/** Shows what went wrong in words the person can use. */
export function complain(error: unknown): void {
  if (error instanceof Error && 'code' in error && error.code === 'cancelled') return;
  const known = error instanceof Error && 'status' in error;
  if (!known) console.error(error);
  toast(known ? error.message : 'Something went wrong. Try again.', { tone: 'error' });
}
