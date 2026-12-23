import { newId, placeDraft, selectionBounds, whenLabel, type ChatMessage, type Draft, type VoiceNote } from '@frog/core';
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

/** What was said, in paragraphs. A longer silence starts a new one. */
export function paragraphs(note: Pick<VoiceNote, 'lines'>): string[] {
  const out: string[] = [];
  let end = -Infinity;
  for (const { at, text } of note.lines) {
    const last = out.at(-1);
    if (last && at - end < 6 && last.length < 420) out[out.length - 1] = `${last} ${text}`;
    else out.push(text);
    // About 14 letters are said in a second.
    end = at + text.length / 14;
  }
  return out;
}

/** What "Add to page" writes for a voice note. */
export function transcript(note: VoiceNote): Draft {
  const title = `Voice note, ${whenLabel(note.createdAt, 0).replace(/^\w+, | at .*$/g, '')}`;
  return { title, placement: 'this_page', blocks: [{ type: 'heading', text: title }, ...paragraphs(note).map((text) => ({ type: 'text' as const, text }))] };
}

/** Puts a draft on the open page, or on new pages after it, and shows it. One undo takes it all back. */
export function putOnPage(editor: Editor, draft: Draft): void {
  const { notebook } = editor;
  if (!notebook.canEdit) return;
  editor.finish();
  const placed = placeDraft(draft, { page: editor.page, elements: editor.elements, pages: notebook.state.pages }, Date.now(), newId);
  const same = placed.pageId === editor.page?.id;
  notebook.edit({ pages: placed.pages, elements: placed.elements, pageId: placed.pageId });
  if (!same) {
    editor.go(placed.pageId);
    return;
  }
  // Marked, so it is clear what is new and it can be moved right away.
  const added = placed.elements.filter((el) => el.pageId === placed.pageId);
  editor.select(added.map((el) => el.id));
  const box = selectionBounds(added);
  if (box) editor.reveal(box, true);
}
