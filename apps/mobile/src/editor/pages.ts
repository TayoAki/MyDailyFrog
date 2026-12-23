import { byOrder, newId, ordersAfter, pageName, template, type Id, type Page } from '@frog/core';
import type { ViewInstance } from 'react-native';
import { useSession } from '@/data/session';
import { exportNotebook } from '@/dialogs/Export';
import { planFrom } from '@/dialogs/PlanItem';
import { chooseTemplate } from '@/dialogs/Templates';
import { askText } from '@/ui/Dialog';
import { openMenu } from '@/ui/Menu';
import { toast, type Box } from '@/ui/overlay';
import type { Editor } from './editor';

/** Adds a page after the open one. Without a template it gets the same paper. */
export function addPage(editor: Editor, paper?: string): void {
  const { notebook, page } = editor;
  const now = Date.now();
  const next: Page = { id: newId(), title: '', template: paper ?? page?.template ?? 'dots', order: ordersAfter(notebook.state.pages, page?.id ?? null)[0]!, createdAt: now, updatedAt: now };
  notebook.edit({ pages: [next], pageId: next.id });
  editor.go(next.id);
}

export function openAddPage(editor: Editor, anchor: ViewInstance): void {
  const paper = template(editor.page?.template ?? 'dots');
  openMenu(anchor, [
    { label: 'Same paper', detail: paper.name, icon: 'page', run: () => addPage(editor) },
    { label: 'Choose a template', detail: 'Planners, music, storyboards…', icon: 'pages', run: () => chooseTemplate(paper.id, (id) => addPage(editor, id)) },
  ]);
}

function duplicatePage(editor: Editor, page: Page): void {
  const { notebook } = editor;
  const now = Date.now();
  const copy: Page = { ...page, id: newId(), title: page.title && `${page.title} copy`.slice(0, 120), order: ordersAfter(notebook.state.pages, page.id)[0]!, createdAt: now, updatedAt: now };
  const groups = new Map<Id, Id>();
  const elements = (notebook.state.elements[page.id] ?? []).map((el) => {
    if (el.group && !groups.has(el.group)) groups.set(el.group, newId());
    return { ...el, id: newId(), pageId: copy.id, group: el.group && groups.get(el.group) };
  });
  notebook.edit({ pages: [copy], elements, pageId: copy.id });
  editor.go(copy.id);
}

function deletePage(editor: Editor, page: Page, at: number): void {
  const { notebook } = editor;
  if (editor.page?.id === page.id) {
    const near = notebook.state.pages[at + 1] ?? notebook.state.pages[at - 1];
    if (near) editor.go(near.id);
  }
  notebook.edit({ removePages: [page.id], pageId: page.id });
  toast(`${pageName(page, at)} was deleted.`, { action: { label: 'Undo', run: () => editor.undo() } });
}

function movePage(editor: Editor, page: Page, to: number): void {
  const rest = editor.notebook.state.pages.filter((p) => p.id !== page.id).sort(byOrder);
  const order = to <= 0 ? (rest[0]?.order ?? 1) - 1 : ordersAfter(rest, rest[to - 1]?.id ?? null)[0]!;
  editor.notebook.edit({ pages: [{ ...page, order }], pageId: page.id });
}

export function renamePage(editor: Editor, page: Page): void {
  askText({
    title: 'Rename page',
    label: 'Page name',
    value: page.title,
    action: 'Rename',
    run: (title) => editor.notebook.edit({ pages: [{ ...(editor.notebook.state.pages.find((p) => p.id === page.id) ?? page), title }], pageId: page.id }),
  });
}

/** What can be done with a page of the rail. */
export function openPageMenu(editor: Editor, anchor: ViewInstance | Box, page: Page): void {
  const { pages, summary } = editor.notebook.state;
  const at = pages.findIndex((p) => p.id === page.id);
  const edit = editor.notebook.canEdit;
  const signedIn = useSession.getState().phase === 'in';
  openMenu(anchor, [
    edit && { label: 'Rename', icon: 'pen', run: () => renamePage(editor, page) },
    edit && { label: 'Duplicate', icon: 'copy', run: () => duplicatePage(editor, page) },
    edit && {
      label: 'Change paper',
      icon: 'page',
      run: () => chooseTemplate(page.template, (id) => editor.notebook.edit({ pages: [{ ...page, template: id }], pageId: page.id })),
    },
    signedIn && { label: 'Add to planner', icon: 'calendar', run: () => planFrom({ title: page.title, notebookId: editor.notebook.id, pageId: page.id }) },
    summary && { label: 'Export page', icon: 'download', run: () => exportNotebook(summary, { pageId: page.id, from: editor.notebook.remote }) },
    edit && 'divider',
    edit && { label: 'Move up', icon: 'arrowUp', disabled: at <= 0, run: () => movePage(editor, page, at - 1) },
    edit && { label: 'Move down', icon: 'arrowDown', disabled: at >= pages.length - 1, run: () => movePage(editor, page, at + 1) },
    edit && 'divider',
    edit && { label: 'Delete', icon: 'trash', danger: true, disabled: pages.length < 2, run: () => deletePage(editor, page, at) },
  ]);
}
