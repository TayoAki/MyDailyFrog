import { colors } from '@frog/core';
import { View } from 'react-native';
import { T } from './Text';

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = [words[0], words.length > 1 ? words[words.length - 1] : ''].map((w) => (w ? [...w][0] : ''));
  return letters.join('').toUpperCase() || '?';
}

export function Avatar({ name, size = 48, dot }: { name: string; size?: number; dot?: boolean }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.mint, alignItems: 'center', justifyContent: 'center' }}>
      <T bold size={Math.round(size * 0.35)} selectable={false}>
        {initials(name)}
      </T>
      {dot ? <View style={{ position: 'absolute', right: 0, top: 0, width: 13, height: 13, borderRadius: 7, borderWidth: 2, borderColor: colors.white, backgroundColor: colors.record }} /> : null}
    </View>
  );
}
