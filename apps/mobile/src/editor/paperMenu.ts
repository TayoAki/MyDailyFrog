import { contains, newId, pick, selectionBounds, type Id, type Point } from '@frog/core';
import * as Clipboard from 'expo-clipboard';
import type { Notebook } from '@/data/notebook';
import { fileUrl } from '@/data/api';
import { readFile } from '@/data/files';
import { pickPicture } from '@/lib/pictures';
import { openMenu } from '@/ui/Menu';
import { complain } from '@/ui/overlay';
import type { Editor } from './editor';

/** Brings a picture along when it is pasted in another notebook. */
export const takeFile =
  (to: Notebook) =>
  async (from: Notebook, id: Id): Promise<Id> => {
    const data = (await readFile(id)) ?? new Uint8Array(await (await fetch(fileUrl(from.remote, id))).arrayBuffer());
    const copy = newId();
    await to.addFile(copy, data, data[0] === 0x89 ? 'image/png' : 'image/jpeg');
    return copy;
  };

export function copySelection(editor: Editor, cut = false): void {
  const words = editor.copy();
  if (words === null) return;
  void Clipboard.setStringAsync(words).catch(() => {});
  if (cut) editor.remove();
}

async function pasteAt(editor: Editor, at: Point): Promise<void> {
  // Browsers may refuse to say what is on the clipboard. Then it is most likely what was copied here.
  const words = await Clipboard.getStringAsync().catch(() => null);
  if (words === null || editor.holds(words)) await editor.paste(at, takeFile(editor.notebook));
  else editor.pasteText(words, at);
}

export const addPicture = (editor: Editor): void => void pickPicture().then((p) => p && editor.addPicture(p)).catch(complain);

/** What can be done where someone pressed long or clicked with the right button. */
export function openPaperMenu(editor: Editor, screen: Point, at: Point): void {
  if (!editor.notebook.canEdit) return;
  const box = selectionBounds(editor.selected());
  if (!box || !contains(box, at)) {
    const hit = pick(editor.elements, at);
    editor.select(hit ? (hit.group ? editor.elements.filter((el) => el.group === hit.group) : [hit]).map((el) => el.id) : []);
  }
  const some = editor.state.selection.length;
  openMenu(
    { x: screen.x, y: screen.y, w: 0, h: 0 },
    some
      ? [
          { label: 'Cut', icon: 'close', run: () => copySelection(editor, true) },
          { label: 'Copy', icon: 'copy', run: () => copySelection(editor) },
          { label: 'Paste', icon: 'sticky', run: () => void pasteAt(editor, at).catch(complain) },
          { label: 'Duplicate', icon: 'plus', run: () => editor.duplicate() },
          'divider',
          { label: 'Bring to front', icon: 'front', run: () => editor.restack('front') },
          { label: 'Send to back', icon: 'back', run: () => editor.restack('back') },
          some > 1 && { label: editor.grouped ? 'Ungroup' : 'Group', icon: 'shapes', run: () => editor.toggleGroup() },
          'divider',
          { label: 'Delete', icon: 'trash', danger: true, run: () => editor.remove() },
        ]
      : [
          { label: 'Paste', icon: 'sticky', run: () => void pasteAt(editor, at).catch(complain) },
          { label: 'Select all', icon: 'fit', run: () => editor.selectAll() },
          { label: 'Add a picture', icon: 'image', run: () => addPicture(editor) },
        ],
    { width: 220 },
  );
}
