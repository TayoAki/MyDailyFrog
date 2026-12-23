import { useEffect, type RefObject } from 'react';
import { Keyboard, type ViewInstance } from 'react-native';
import type { Camera } from './camera';
import type { Editor } from './editor';

/** Moves the page up when the keyboard would cover what someone is typing. */
export function useKeyboardRoom(editor: Editor, camera: Camera, stage: RefObject<ViewInstance | null>): void {
  useEffect(() => {
    let usual: number | null = null;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      if (!editor.state.editing) return;
      stage.current?.measureInWindow((_x, y, _w, h) => {
        const area = camera.stage.value;
        usual ??= area.bottom;
        camera.stage.value = { ...area, bottom: Math.max(usual, y + h - e.endCoordinates.screenY) };
        editor.follow();
      });
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      if (usual === null) return;
      camera.stage.value = { ...camera.stage.value, bottom: usual };
      usual = null;
      camera.pan(0, 0);
      editor.finish();
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [editor, camera, stage]);
}
