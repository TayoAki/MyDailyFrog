import { colors } from '@frog/core';
import { useEffect, type ReactNode } from 'react';
import { BackHandler, Platform, View } from 'react-native';
import { useInsets } from '@/lib/insets';
import { useCovered } from '@/lib/keyboard';
import { useLayout } from '@/lib/layout';

/** How much a panel takes from the width, where it does not cover everything. */
export const SIDE = 370;

/** The panel beside a page or the planner, or over it on a phone. The question is asked at its lower end, right above the keyboard. */
export function Side({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { compact } = useLayout();
  const insets = useInsets();
  const covered = useCovered();
  // The back button of Android leaves the panel before it leaves the screen.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);
  return (
    <View
      role="complementary"
      style={[
        compact
          ? { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 3, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }
          : { width: SIDE + insets.right, paddingRight: insets.right, borderLeftWidth: 1, borderColor: '#e0e7de' },
        { backgroundColor: colors.white, paddingBottom: covered || insets.bottom },
      ]}>
      {children}
    </View>
  );
}
