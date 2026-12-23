import { useSyncExternalStore } from 'react';

const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
let current = NONE;
let probe: HTMLElement | null = null;

/** Browsers only give the safe area to CSS, so an invisible element is measured. */
function read(): void {
  if (!probe) {
    probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(probe);
  }
  const s = getComputedStyle(probe);
  const next = { top: parseFloat(s.paddingTop) || 0, right: parseFloat(s.paddingRight) || 0, bottom: parseFloat(s.paddingBottom) || 0, left: parseFloat(s.paddingLeft) || 0 };
  if (next.top !== current.top || next.right !== current.right || next.bottom !== current.bottom || next.left !== current.left) current = next;
}

function subscribe(changed: () => void): () => void {
  const update = () => {
    const before = current;
    read();
    if (before !== current) changed();
  };
  update();
  window.addEventListener('resize', update);
  return () => window.removeEventListener('resize', update);
}

export function useInsets() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => NONE,
  );
}
