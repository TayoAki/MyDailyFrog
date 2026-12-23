import { isMac, useKeys } from '@/lib/hooks';
import { useOverlays } from '@/ui/overlay';
import type { Camera } from './camera';
import type { Editor } from './editor';
import { addPicture } from './paperMenu';
import { refit } from './select';
import type { Tool } from './tools';

const TOOL_KEYS: Record<string, Tool> = { v: 'select', p: 'pen', b: 'pen', h: 'highlighter', e: 'eraser', t: 'text', n: 'sticky', s: 'shape' };
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Keyboard shortcuts of the notebook. Copying and pasting is in `clipboard.web.ts`. */
export function useShortcuts(editor: Editor, camera: Camera, active: boolean): void {
  const covered = useOverlays((s) => s.layers.length > 0);
  useKeys((e, typing) => {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const key = e.key.toLowerCase();
    const { editing, selection, tool, panel } = editor.state;

    if (e.key === 'Escape') {
      if (editing) editor.finish();
      else if (typing) (e.target as HTMLElement).blur();
      else if (selection.length) editor.select([]);
      else if (tool !== 'select') editor.setTool('select');
      else if (panel) editor.setPanel(null);
      return true;
    }
    if (typing) {
      if (!editing || !mod) return false;
      if (e.key === 'Enter') editor.finish();
      else if (key === 'b' && editing.type === 'text') editor.change((el) => (el.type === 'text' ? refit({ ...el, weight: el.weight === 700 ? 400 : 700 }) : el));
      else return false;
      return true;
    }

    if (mod && (key === '=' || key === '+')) return (camera.zoomStep(1), true);
    if (mod && key === '-') return (camera.zoomStep(-1), true);
    if (mod && key === '0') return (camera.glide(camera.home), true);
    if (e.key === 'PageDown' || e.key === 'PageUp') return (editor.step(e.key === 'PageDown' ? 1 : -1), true);
    const arrow = ARROWS[e.key];
    if (arrow && !(selection.length && editor.notebook.canEdit)) {
      // Lists and radio buttons have their own use for the arrows.
      if ((e.target as HTMLElement).closest?.('[role="radiogroup"], [role="toolbar"], [role="navigation"]')) return false;
      camera.pan(-arrow[0] * 80, -arrow[1] * 80);
      return true;
    }
    if (!editor.notebook.canEdit) return false;

    if (arrow) return (editor.nudge(arrow[0] * (e.shiftKey ? 10 : 1), arrow[1] * (e.shiftKey ? 10 : 1)), true);
    if (mod) {
      if (key === 'z') return (e.shiftKey ? editor.redo() : editor.undo(), true);
      if (key === 'y') return (editor.redo(), true);
      if (key === 'a') return (editor.selectAll(), true);
      if (key === 'd') return (editor.duplicate(), true);
      if (key === 'g') return (selection.length > 1 && editor.toggleGroup(), true);
      return false;
    }
    if (e.altKey) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') return (editor.remove(), true);
    if (e.key === ']' || e.key === '[') return (editor.restack(e.key === ']' ? 'front' : 'back'), true);
    if (e.key === 'Enter') {
      if ((e.target as HTMLElement).closest?.('[role="button"], a')) return false;
      const [only] = editor.selected();
      if (selection.length !== 1 || (only?.type !== 'text' && only?.type !== 'sticky')) return false;
      editor.write(only);
      return true;
    }
    if (key === 'i') return (addPicture(editor), true);
    const next = TOOL_KEYS[key];
    if (next) editor.setTool(next);
    return Boolean(next);
  }, active && !covered);
}
