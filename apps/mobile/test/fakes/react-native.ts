/** Stands in for what the system tells an app. */
type State = 'active' | 'background';
const listeners = new Set<(state: State) => void>();

export const Platform = { OS: 'android' as string };
export const AppState = {
  currentState: 'active' as State,
  addEventListener(_: 'change', run: (state: State) => void) {
    listeners.add(run);
    return { remove: () => listeners.delete(run) };
  },
};
/** Puts the app in the background, or back in front. */
export function bring(state: State): void {
  AppState.currentState = state;
  for (const run of listeners) run(state);
}
