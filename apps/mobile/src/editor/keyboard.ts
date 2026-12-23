import { useEffect } from 'react';
import { Keyboard } from 'react-native';
import type { Camera } from './camera';
import type { Editor } from './editor';

/** Moves the page up when the keyboard would cover what someone is typing. */
export function useKeyboardRoom(editor: Editor, camera: Camera): void {
  useEffect(() => {
    let covered = 0;
    const settle = () => {
      const { editing } = editor.state;
      if (!editing || !covered) return;
      const stage = camera.stage.value;
      camera.stage.value = { ...stage, bottom: Math.max(stage.bottom, covered) };
      camera.reveal({ x: editing.x, y: editing.y, w: Math.min(editing.w, 200), h: editing.h });
    };
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      covered = e.endCoordinates.height;
      settle();
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      covered = 0;
      camera.stage.value = { ...camera.stage.value, bottom: 24 };
      camera.pan(0, 0);
      editor.finish();
    });
    // A growing text stays in sight.
    const stop = editor.store.subscribe((now, before) => {
      if (now.editing && now.editing.h !== before.editing?.h) settle();
    });
    return () => {
      shown.remove();
      hidden.remove();
      stop();
    };
  }, [editor, camera]);
}
