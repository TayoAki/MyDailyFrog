import { colors } from '@frog/core';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Press } from './Press';
import { T } from './Text';

/** A few choices next to each other, of which one counts. */
export function Segments<V extends string>({ name, value, options, onChange, style }: { name: string; value: V; options: { value: V; label: string }[]; onChange: (value: V) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View role="radiogroup" aria-label={name} style={[{ flexDirection: 'row', backgroundColor: '#e9efe5', borderRadius: 14, padding: 4 }, style]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Press
            key={o.value}
            role="radio"
            aria-checked={on}
            onPress={() => !on && onChange(o.value)}
            hover={on ? null : { backgroundColor: 'rgba(255, 255, 255, 0.5)' }}
            style={{ flexGrow: 1, flexShrink: 1, minHeight: 38, paddingHorizontal: 16, borderRadius: 10.5, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.white : 'transparent', boxShadow: on ? '0 1px 3px rgba(16, 42, 32, 0.14)' : undefined }}>
            <T bold={on} size={15} color={on ? colors.ink : colors.muted} numberOfLines={1} selectable={false}>
              {o.label}
            </T>
          </Press>
        );
      })}
    </View>
  );
}
