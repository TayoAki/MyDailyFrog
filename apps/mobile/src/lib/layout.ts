import { useWindowDimensions } from 'react-native';

export type Size = 'wide' | 'medium' | 'compact';

export interface Layout {
  width: number;
  height: number;
  size: Size;
  /** Phones and narrow windows. */
  compact: boolean;
}

/** Wide is the desktop design, medium is a tablet, compact is a phone. */
export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
  // A phone held sideways is wide, but has no room for the desktop layout.
  const size: Size = width < 700 || height < 480 ? 'compact' : width < 1100 ? 'medium' : 'wide';
  return { width, height, size, compact: size === 'compact' };
}
