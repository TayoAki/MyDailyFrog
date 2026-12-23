import { byPaintOrder, type Page, type PageElement } from '@frog/core';
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { useBook } from '@/data/useNotebook';
import { withPreview, type Editor, type EditorState } from './editor';

const NONE: PageElement[] = [];

export function useEditor<T>(editor: Editor, select: (state: EditorState) => T): T {
  return useStore(editor.store, select);
}

/** The open page. When it was deleted elsewhere, the first one. */
export function usePage(editor: Editor): Page | null {
  const pageId = useEditor(editor, (s) => s.pageId);
  return useBook(editor.notebook, (s) => s.pages.find((p) => p.id === pageId) ?? s.pages[0] ?? null);
}

/** What is on the open page, with whatever is being changed right now, back to front. */
export function useDrawn(editor: Editor): PageElement[] {
  const page = usePage(editor);
  const elements = useBook(editor.notebook, (s) => (page && s.elements[page.id]) || NONE);
  const preview = useEditor(editor, (s) => s.preview);
  return useMemo(() => withPreview(elements, preview).slice().sort(byPaintOrder), [elements, preview]);
}

export function useSelected(editor: Editor): PageElement[] {
  const drawn = useDrawn(editor);
  const selection = useEditor(editor, (s) => s.selection);
  const editing = useEditor(editor, (s) => s.editing);
  return useMemo(() => {
    if (editing) return [editing];
    const ids = new Set(selection);
    return ids.size ? drawn.filter((el) => ids.has(el.id)) : NONE;
  }, [drawn, selection, editing]);
}
