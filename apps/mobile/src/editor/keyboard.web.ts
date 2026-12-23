import { useEffect } from 'react';
import type { Camera } from './camera';
import type { Editor } from './editor';

/** Browsers on phones lay the keyboard over the page, so the text being typed is moved above it. */
export function useKeyboardRoom(editor: Editor, camera: Camera): void {
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    let usual: number | null = null;
    const settle = () => {
      const covered = window.innerHeight - seen.height - seen.offsetTop;
      const stage = camera.stage.value;
      if (covered > 80 && editor.state.editing) {
        usual ??= stage.bottom;
        camera.stage.value = { ...stage, bottom: covered };
        const { x, y, w, h } = editor.state.editing;
        camera.reveal({ x, y, w: Math.min(w, 200), h });
      } else if (usual !== null) {
        camera.stage.value = { ...stage, bottom: usual };
        usual = null;
        camera.pan(0, 0);
      }
    };
    seen.addEventListener('resize', settle);
    const stop = editor.store.subscribe((now, before) => {
      if (now.editing && now.editing.h !== before.editing?.h) settle();
    });
    return () => {
      seen.removeEventListener('resize', settle);
      stop();
    };
  }, [editor, camera]);
}
