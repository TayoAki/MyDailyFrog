import type { Remote } from '../../src/data/api';

/** Nobody signs in or out while testing. */
export const onSession = () => () => {};

const remotes: Record<string, Remote> = {};
/** Says where a place is, such as "own". */
export function sendTo(place: string, to: Remote): void {
  remotes[place] = to;
}
export const remote = (place: string): Remote => remotes[place]!;
