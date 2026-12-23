import { elementPrims, type PageElement, type Prim } from '@frog/core';

const cache = new WeakMap<PageElement, Prim[]>();

/** Elements never change in place, so what they look like can be kept. */
export function primsOf(el: PageElement): Prim[] {
  let prims = cache.get(el);
  if (!prims) {
    prims = elementPrims(el);
    cache.set(el, prims);
  }
  return prims;
}
