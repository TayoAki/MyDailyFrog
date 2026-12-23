import type { Id } from '@frog/core';
import { useEffect, useRef, type RefObject } from 'react';
import type { ViewInstance } from 'react-native';

/** What stands where, to find out whether somebody can see what they have just planned. */
const rows = new Map<Id, ViewInstance>();

/** For the view that shows something of the planner. */
export function useRow(id: Id): RefObject<ViewInstance | null> {
  const row = useRef<ViewInstance>(null);
  useEffect(() => {
    const node = row.current;
    if (!node) return;
    rows.set(id, node);
    return () => {
      if (rows.get(id) === node) rows.delete(id);
    };
  }, [id]);
  return row;
}

export interface Place {
  y: number;
  h: number;
}

/** Where a view is in the window. */
export const placeOf = (node: Pick<ViewInstance, 'measureInWindow'>): Promise<Place> => new Promise((resolve) => node.measureInWindow((_x, y, _w, h) => resolve({ y, h })));

/** Where something of the planner is in the window. Something new takes a moment to get there. */
export async function findRow(id: Id): Promise<Place | null> {
  for (let tries = 0; tries < 12; tries++) {
    const node = rows.get(id);
    if (node) return placeOf(node);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return null;
}
