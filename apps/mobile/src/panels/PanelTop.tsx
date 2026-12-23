import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useLayout } from '@/lib/layout';
import { IconButton } from '@/ui/Button';
import { Pip } from '@/ui/Pip';
import { T } from '@/ui/Text';

/** Pip, what the panel is for, and a way out. */
export function PanelTop({ title, onClose, children }: { title: string; onClose: () => void; children?: ReactNode }) {
  const { compact } = useLayout();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: compact ? 18 : 26, paddingRight: compact ? 10 : 18, paddingTop: compact ? 8 : 24, paddingBottom: compact ? 8 : 14 }}>
      <Pip size={compact ? 44 : 56} />
      <T heading={2} bold size={22} numberOfLines={1} style={{ flex: 1, marginLeft: 12 }}>
        {title}
      </T>
      {children}
      <IconButton icon="close" tip="Close" size={40} iconSize={19} onPress={onClose} />
    </View>
  );
}
