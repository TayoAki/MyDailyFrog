import { colors } from '@frog/core';
import { ActivityIndicator, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './Icon';
import { Press, type PressProps } from './Press';
import { T } from './Text';

type Kind = 'primary' | 'plain' | 'soft' | 'danger';

const LOOK: Record<Kind, { back: string; edge: string; text: string; hover: string }> = {
  primary: { back: colors.primary, edge: colors.primary, text: colors.white, hover: '#0f4030' },
  plain: { back: colors.white, edge: colors.border, text: colors.ink, hover: '#f3f7f0' },
  soft: { back: colors.mint, edge: colors.mint, text: colors.ink, hover: '#d3eac2' },
  danger: { back: colors.record, edge: colors.record, text: colors.white, hover: '#9c3f2b' },
};

export interface ButtonProps extends Omit<PressProps, 'children' | 'style' | 'hover'> {
  label: string;
  kind?: Kind;
  icon?: IconName;
  busy?: boolean;
  height?: number;
  style?: StyleProp<ViewStyle>;
}

export function Button({ label, kind = 'plain', icon, busy, height = 48, style, disabled, ...rest }: ButtonProps) {
  const look = LOOK[kind];
  return (
    <Press
      {...rest}
      aria-busy={busy}
      disabled={disabled || busy}
      hover={{ backgroundColor: look.hover }}
      style={[
        {
          height,
          paddingHorizontal: 20,
          borderRadius: 13,
          borderWidth: 1,
          borderColor: look.edge,
          backgroundColor: look.back,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        },
        style,
      ]}>
      {busy ? <ActivityIndicator size="small" color={look.text} /> : icon ? <Icon name={icon} size={20} color={look.text} /> : null}
      <T bold color={look.text} numberOfLines={1} selectable={false}>
        {label}
      </T>
    </Press>
  );
}

export function IconButton({ icon, tip, size = 44, iconSize = 22, color = colors.ink, active, style, ...rest }: Omit<PressProps, 'children' | 'hover'> & { icon: IconName; tip: string; size?: number; iconSize?: number; color?: string; active?: boolean }) {
  return (
    <Press
      {...rest}
      tip={tip}
      aria-selected={active}
      hover={{ backgroundColor: active ? colors.mint : '#eef4e9' }}
      style={[{ width: size, height: size, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? colors.mint : 'transparent' }, style]}>
      <Icon name={icon} size={iconSize} color={color} />
    </Press>
  );
}

/** Text that acts, such as "Edit profile". */
export function LinkButton({ label, icon, after, color = colors.ink, size = 16, style, ...rest }: Omit<PressProps, 'children' | 'hover'> & { label: string; icon?: IconName; after?: IconName; color?: string; size?: number }) {
  return (
    <Press {...rest} hitSlop={8} hover={{ opacity: 0.7 }} style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, alignSelf: 'flex-start' }, style]}>
      {icon ? <Icon name={icon} size={18} color={color} /> : null}
      <T bold size={size} color={color} selectable={false}>
        {label}
      </T>
      {after ? <Icon name={after} size={18} color={color} /> : null}
    </Press>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <View role="status" style={{ alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
      <ActivityIndicator color={colors.primary} />
      {label ? <T color={colors.muted}>{label}</T> : null}
    </View>
  );
}
