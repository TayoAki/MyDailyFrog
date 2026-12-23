import { colors, type FontName } from '@frog/core';
import { Text, type TextProps } from 'react-native';
import { family } from '@/lib/family';

export interface TProps extends TextProps {
  size?: number;
  bold?: boolean;
  font?: FontName;
  color?: string;
  line?: number;
  center?: boolean;
  /** Level of a heading, for screen readers. */
  heading?: 1 | 2 | 3;
}

export function T({ size = 16, bold = false, font = 'sans', color = colors.ink, line, center, heading, style, ...rest }: TProps) {
  return (
    <Text
      // Buttons and rows have fixed heights, so very large system text sizes are capped.
      maxFontSizeMultiplier={1.25}
      {...(heading ? { role: 'heading', 'aria-level': heading } : null)}
      {...rest}
      style={[{ fontFamily: family(font, bold ? 700 : 400), fontSize: size, color, lineHeight: line, textAlign: center ? 'center' : undefined }, style]}
    />
  );
}
