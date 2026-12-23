import type { Id } from '@frog/core';
import { useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import type { Remote } from './api';
import { acquire, release } from './library';
import type { Notebook, NotebookState } from './notebook';

/** Opens a notebook for as long as the component is on screen. */
export function useNotebook(id: Id, from?: Remote): Notebook {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a notebook does not move to another server while it is open
  const handle = useMemo(() => ({ notebook: acquire(id, from), held: true }), [id]);
  useEffect(() => {
    // In development, effects run twice. The second time has to open the notebook again.
    if (!handle.held) {
      handle.notebook = acquire(id, from);
      handle.held = true;
    }
    return () => {
      handle.held = false;
      release(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle]);
  return handle.notebook;
}

export function useBook<T>(notebook: Notebook, select: (state: NotebookState) => T): T {
  return useStore(notebook.store, select);
}
