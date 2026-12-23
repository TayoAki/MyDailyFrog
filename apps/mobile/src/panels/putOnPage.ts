import { newId, placeDraft, selectionBounds, type ChatMessage, type Draft } from '@frog/core';
import type { Chat } from '@/data/chat';
import type { Editor } from '@/editor/editor';

/** What "Insert with citation" writes: the answer, followed by where it comes from. */
export function citation(question: string, answer: ChatMessage): Draft {
  const words = question.replace(/\s+/g, ' ').trim();
  const cut = words.length > 60 ? `${words.slice(0, 60).replace(/\s+\S*$/, '')}…` : words;
  return {
    title: cut || 'Research',
    placement: 'this_page',
    blocks: [{ type: 'text', text: answer.text }, ...answer.sources.map((s) => ({ type: 'source' as const, title: s.title, publisher: s.site, url: s.url }))],
  };
}

/** Puts a draft on the open page, or on new pages after it, and shows it. One undo takes it all back. */
export function putOnPage(editor: Editor, chat: Chat, message: ChatMessage, draft: Draft): void {
  const { notebook } = editor;
  if (!notebook.canEdit) return;
  editor.finish();
  const placed = placeDraft(draft, { page: editor.page, elements: editor.elements, pages: notebook.state.pages }, Date.now(), newId);
  const same = placed.pageId === editor.page?.id;
  notebook.edit({ pages: placed.pages, elements: placed.elements, pageId: placed.pageId });
  chat.markAdded(message.id);
  if (!same) {
    editor.go(placed.pageId);
    return;
  }
  // Marked, so it is clear what is new and it can be moved right away.
  const added = placed.elements.filter((el) => el.pageId === placed.pageId);
  editor.select(added.map((el) => el.id));
  const box = selectionBounds(added);
  if (box) editor.reveal(box);
}
