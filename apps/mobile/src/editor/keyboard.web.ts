import { useEffect, type RefObject } from 'react';
import type { ViewInstance } from 'react-native';
import type { Camera } from './camera';
import type { Editor } from './editor';

/** Browsers on phones lay the keyboard over the page, so the text being typed is moved above it. */
export function useKeyboardRoom(editor: Editor, camera: Camera, stage: RefObject<ViewInstance | null>): void {
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    let usual: number | null = null;
    const settle = () => {
      const node = stage.current as unknown as HTMLElement | null;
      if (!node) return;
      const covered = node.getBoundingClientRect().bottom - seen.offsetTop - seen.height;
      const area = camera.stage.value;
      if (covered > 60 && editor.state.editing) {
        usual ??= area.bottom;
        camera.stage.value = { ...area, bottom: covered };
        editor.follow();
      } else if (usual !== null) {
        camera.stage.value = { ...area, bottom: usual };
        usual = null;
        camera.pan(0, 0);
      }
    };
    seen.addEventListener('resize', settle);
    return () => seen.removeEventListener('resize', settle);
  }, [editor, camera, stage]);
}
