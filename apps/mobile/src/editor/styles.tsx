import { HIGHLIGHT_COLORS, HIGHLIGHT_WIDTHS, MORE_COLORS, PEN_COLORS, PEN_WIDTHS, STICKY_COLORS, type FontName } from '@frog/core';
import { View, type ViewInstance } from 'react-native';
import { openMenu } from '@/ui/Menu';
import { openPopover } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import type { PaletteName } from './tools';

export const FONT_LABELS: Record<FontName, string> = { hand: 'Handwriting', sans: 'Clean', serif: 'Classic' };

export const TEXT_SIZES = [
  { name: 'Tiny', size: 18 },
  { name: 'Small', size: 23 },
  { name: 'Normal', size: 29 },
  { name: 'Large', size: 38 },
  { name: 'Title', size: 55 },
  { name: 'Huge', size: 80 },
];

const COLORS: Record<PaletteName, readonly string[]> = {
  pen: [...PEN_COLORS, ...MORE_COLORS],
  highlighter: HIGHLIGHT_COLORS,
  sticky: STICKY_COLORS,
};

const NAMES: Record<string, string> = {
  '#174e39': 'Green',
  '#ec9465': 'Orange',
  '#9d84d5': 'Purple',
  '#1f2d3d': 'Black',
  '#c2412d': 'Red',
  '#2f6fb7': 'Blue',
  '#2f8f6b': 'Mint',
  '#d39a1e': 'Gold',
  '#7a4b2a': 'Brown',
  '#ffe993': 'Yellow',
  '#ffc9b5': 'Peach',
  '#cfeab9': 'Light green',
  '#c9dcff': 'Light blue',
  '#e2d3ff': 'Lilac',
  '#ffefa3': 'Yellow',
  '#ffd9c7': 'Peach',
  '#dff0cf': 'Light green',
  '#d5e4ff': 'Light blue',
  '#e9ddff': 'Lilac',
};
export const colorName = (color: string): string => NAMES[color] ?? 'Colour';

/** A dot of colour. The one in use has a ring. */
export function Swatch({ color, size = 22, on }: { color: string; size?: number; on?: boolean }) {
  return (
    <View style={{ width: size + 8, height: size + 8, borderRadius: size, borderWidth: 2, borderColor: on ? color : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, borderWidth: 1, borderColor: 'rgba(16, 42, 32, 0.12)' }} />
    </View>
  );
}

/** All colours of a kind. With `clear`, there is a way to have none. */
export function openColors(anchor: ViewInstance, name: PaletteName, value: string | null, pick: (color: string) => void, clear?: () => void): void {
  openPopover(anchor, (close) => (
    <View role="radiogroup" aria-label="Colours" style={{ flexDirection: 'row', flexWrap: 'wrap', width: name === 'pen' ? 152 : 236, padding: 10 }}>
      {COLORS[name].map((color) => (
        <Press
          key={color}
          role="radio"
          aria-checked={color === value}
          tip={colorName(color)}
          onPress={() => {
            close();
            pick(color);
          }}
          style={{ width: 43, height: 43, alignItems: 'center', justifyContent: 'center' }}>
          <Swatch color={color} size={26} on={color === value} />
        </Press>
      ))}
      {clear ? (
        <Press
          onPress={() => {
            close();
            clear();
          }}
          hover={{ backgroundColor: '#f0f5ec' }}
          style={{ height: 38, paddingHorizontal: 12, borderRadius: 9, justifyContent: 'center' }}>
          <T bold={value === null} selectable={false}>
            No fill
          </T>
        </Press>
      ) : null}
    </View>
  ));
}

export function widthMenu(anchor: ViewInstance, name: 'pen' | 'highlighter', value: number, pick: (width: number) => void): void {
  openMenu(
    anchor,
    (name === 'pen' ? PEN_WIDTHS : HIGHLIGHT_WIDTHS).map((width) => ({ label: `${width} px`, checked: width === value, line: width, run: () => pick(width) })),
    { width: 190 },
  );
}
