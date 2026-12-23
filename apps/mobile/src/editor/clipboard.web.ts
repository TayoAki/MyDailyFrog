import { useEffect } from 'react';
import { preparePicture } from '@/lib/pictures.web';
import { complain, useOverlays } from '@/ui/overlay';
import type { Editor } from './editor';
import { takeFile } from './paperMenu';

/** Lets the browser's own copy, cut and paste work on what is on the page. */
export function useClipboard(editor: Editor): void {
  useEffect(() => {
    const elsewhere = () => {
      const el = document.activeElement;
      return useOverlays.getState().layers.length > 0 || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    };
    const copy = (e: ClipboardEvent) => {
      // Text that is marked in Pip's answer is what the person wants then.
      if (elsewhere() || !e.clipboardData || !window.getSelection()?.isCollapsed) return;
      const words = editor.copy();
      if (words === null) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', words);
      if (e.type === 'cut') editor.remove();
    };
    const paste = (e: ClipboardEvent) => {
      if (elsewhere() || !e.clipboardData || !editor.notebook.canEdit) return;
      e.preventDefault();
      const words = e.clipboardData.getData('text/plain');
      const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
      if (editor.holds(words) && !files.length) void editor.paste(null, takeFile(editor.notebook)).catch(complain);
      else if (files.length) void Promise.all(files.slice(0, 5).map(async (f) => editor.addPicture(await preparePicture(f)))).catch(complain);
      else editor.pasteText(words);
    };
    document.addEventListener('copy', copy);
    document.addEventListener('cut', copy);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', copy);
      document.removeEventListener('paste', paste);
    };
  }, [editor]);
}
