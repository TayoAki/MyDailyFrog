import { useEffect, type RefObject } from 'react';

/**
 * A press on a button here does not give it the keyboard, so keys go on working for the paper.
 * With `writing`, the cursor also stays in the text that someone is typing on the paper.
 */
export function useKeepFocus(node: RefObject<unknown>, writing = false): void {
  useEffect(() => {
    const el = node.current as HTMLElement | null;
    const keep = (e: MouseEvent) => {
      e.preventDefault();
      const now = document.activeElement;
      if (now instanceof HTMLElement && !(writing && now.id === 'writing')) now.blur();
    };
    el?.addEventListener('mousedown', keep);
    return () => el?.removeEventListener('mousedown', keep);
  }, [node, writing]);
}
