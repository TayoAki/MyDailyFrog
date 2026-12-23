import { useEffect, useRef, type ReactNode } from 'react';
import { Platform, View, type ViewInstance } from 'react-native';

/** Something else covers this completely while it is `hidden`. Screen readers and the Tab key then leave it out. */
export function Behind({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  const box = useRef<ViewInstance>(null);
  useEffect(() => {
    if (Platform.OS === 'web') (box.current as unknown as HTMLElement).inert = hidden;
  }, [hidden]);
  return (
    <View ref={box} style={{ flex: 1 }} collapsable={false} aria-hidden={hidden}>
      {children}
    </View>
  );
}
