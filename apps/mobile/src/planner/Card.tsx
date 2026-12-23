import { colors } from '@frog/core';
import type { ReactNode } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { T } from '@/ui/Text';

/** Screen readers for browsers can jump from part to part. On a phone, the name would be read in addition to the heading. */
const region = (name: string) => (Platform.OS === 'web' ? ({ role: 'region', 'aria-label': name } as const) : null);

/** A white sheet with a heading above it, for one part of a day. */
export function Card({ title, count, action, children, style }: { title: string; count?: number; action?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View {...region(title)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, marginBottom: 8, marginHorizontal: 4 }}>
        <T heading={2} bold size={18} style={{ flexShrink: 1 }}>
          {title}
        </T>
        {count ? (
          <T size={16} color={colors.muted}>
            {count}
          </T>
        ) : null}
        <View style={{ flex: 1 }} />
        {action}
      </View>
      <View style={[{ backgroundColor: colors.white, borderWidth: 1, borderColor: '#dfe7dc', borderRadius: 18, overflow: 'hidden' }, style]}>{children}</View>
    </View>
  );
}
