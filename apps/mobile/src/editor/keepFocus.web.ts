import { useEffect, type RefObject } from 'react';

/** Pressing a button here does not take the cursor out of the text someone is typing. */
export function useKeepFocus(node: RefObject<unknown>): void {
  useEffect(() => {
    const el = node.current as HTMLElement | null;
    const keep = (e: MouseEvent) => {
      if (document.activeElement instanceof HTMLTextAreaElement) e.preventDefault();
    };
    el?.addEventListener('mousedown', keep);
    return () => el?.removeEventListener('mousedown', keep);
  }, [node]);
}
