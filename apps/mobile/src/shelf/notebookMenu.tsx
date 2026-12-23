import type { ViewInstance } from 'react-native';
import { duplicate, leave, removeForever, setFavorite, setTrashed, withNotebook, type ShelfItem } from '@/data/library';
import { chooseCover } from '@/dialogs/ChooseCover';
import { exportNotebook } from '@/dialogs/Export';
import { planFrom } from '@/dialogs/PlanItem';
import { shareNotebook } from '@/dialogs/Share';
import { askText, confirm } from '@/ui/Dialog';
import { openMenu } from '@/ui/Menu';
import { complain, toast, type Box } from '@/ui/overlay';

const attempt = (work: Promise<unknown>) => void work.catch(complain);

export function moveToTrash(item: ShelfItem): Promise<void> {
  return setTrashed(item.id, true).then(() => toast(`${item.title} is in the trash.`, { action: { label: 'Undo', run: () => attempt(setTrashed(item.id, false)) } }));
}

export function openNotebookMenu(anchor: ViewInstance | Box, item: ShelfItem, align: 'start' | 'end' = 'end'): void {
  const owner = item.role === 'owner';
  const edit = item.role !== 'viewer';
  if (item.trashedAt) {
    openMenu(
      anchor,
      [
        { label: 'Restore', icon: 'restore', run: () => attempt(setTrashed(item.id, false).then(() => toast(`${item.title} is back on your shelf.`))) },
        {
          label: 'Delete forever',
          icon: 'trash',
          danger: true,
          run: () =>
            confirm({
              title: 'Delete forever?',
              body: `${item.title} and its ${item.pageCount === 1 ? 'page' : `${item.pageCount} pages`} will be gone for everyone. This cannot be undone.`,
              action: 'Delete forever',
              danger: true,
              run: () => removeForever(item.id),
            }),
        },
      ],
      { align },
    );
    return;
  }
  openMenu(
    anchor,
    [
      { label: item.favorite ? 'Remove from favorites' : 'Add to favorites', icon: item.favorite ? 'starred' : 'star', run: () => attempt(setFavorite(item.id, !item.favorite)) },
      edit && {
        label: 'Rename',
        icon: 'pen',
        run: () => askText({ title: 'Rename notebook', label: 'Notebook name', value: item.title, action: 'Rename', run: (title) => withNotebook(item.id, (n) => n.setDetails({ title })) }),
      },
      edit && { label: 'Change cover', icon: 'book', run: () => chooseCover(item) },
      { label: 'Duplicate', icon: 'copy', run: () => attempt(duplicate(item.id).then(() => toast('The copy is on your shelf.'))) },
      { label: 'Add to planner', icon: 'calendar', run: () => planFrom({ notebookId: item.id }) },
      'divider',
      { label: 'Share', icon: 'share', run: () => shareNotebook(item) },
      { label: 'Export', icon: 'download', run: () => exportNotebook(item) },
      'divider',
      owner
        ? { label: 'Move to trash', icon: 'trash', danger: true, run: () => attempt(moveToTrash(item)) }
        : {
            label: 'Remove from shelf',
            icon: 'leave',
            danger: true,
            run: () =>
              confirm({
                title: 'Remove from your shelf?',
                body: `You will no longer be able to open ${item.title}, unless ${item.owner.name} shares it with you again.`,
                action: 'Remove',
                danger: true,
                run: () => leave(item.id),
              }),
          },
    ],
    { align },
  );
}
