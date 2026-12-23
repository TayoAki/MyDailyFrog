import { colors } from '@frog/core';
import { useState, type ReactNode, type Ref } from 'react';
import { Platform, TextInput, View, type StyleProp, type TextInputInstance, type TextInputProps, type ViewInstance, type ViewStyle } from 'react-native';
import { family } from '@/lib/family';
import { Icon, type IconName } from './Icon';
import { Press } from './Press';
import { T } from './Text';

export function Label({ children, htmlFor, style }: { children: ReactNode; htmlFor?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ marginBottom: 11 }, style]}>
      <T bold size={17} id={htmlFor}>
        {children}
      </T>
    </View>
  );
}

export function Problem({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <View role="alert" style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
      <Icon name="warning" size={18} color={colors.record} />
      <T size={15} line={21} color={colors.record} style={{ flex: 1 }}>
        {children}
      </T>
    </View>
  );
}

export interface InputProps extends TextInputProps {
  /** Read out by screen readers when there is no visible label. */
  name: string;
  icon?: IconName;
  after?: ReactNode;
  box?: StyleProp<ViewStyle>;
  invalid?: boolean;
  ref?: Ref<TextInputInstance>;
}

/** Phones zoom in on inputs with small text, so it is never below 16. */
export function Input({ name, icon, after, box, invalid, style, multiline, onFocus, onBlur, ...rest }: InputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        {
          minHeight: 48,
          borderWidth: 1,
          borderRadius: 13,
          borderColor: invalid ? colors.record : focused ? colors.primary : colors.border,
          boxShadow: focused ? '0 0 0 3px rgba(23, 78, 57, 0.12)' : undefined,
          backgroundColor: colors.white,
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
        },
        box,
      ]}>
      {icon ? (
        <View style={{ paddingLeft: 14 }}>
          <Icon name={icon} size={20} color={colors.muted} />
        </View>
      ) : null}
      <TextInput
        aria-label={name}
        placeholderTextColor="#7d8d84"
        maxFontSizeMultiplier={1.25}
        {...rest}
        multiline={multiline}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          {
            flex: 1,
            minWidth: 0,
            minHeight: 46,
            paddingHorizontal: icon ? 10 : 16,
            paddingVertical: multiline ? 12 : 0,
            fontFamily: family('sans'),
            fontSize: 16,
            lineHeight: multiline ? 23 : undefined,
            color: colors.ink,
            textAlignVertical: multiline ? 'top' : 'center',
            outlineWidth: 0,
          },
          style,
        ]}
      />
      {after}
    </View>
  );
}

/** Looks like a field, opens a menu. */
export function Select({ name, value, onOpen, icon, height = 48, style, disabled }: { name: string; value: string; onOpen: (anchor: ViewInstance) => void; icon?: IconName; height?: number; style?: StyleProp<ViewStyle>; disabled?: boolean }) {
  const [node, setNode] = useState<ViewInstance | null>(null);
  return (
    <Press
      ref={setNode}
      aria-label={`${name}: ${value}`}
      aria-haspopup={Platform.OS === 'web' ? 'menu' : undefined}
      disabled={disabled}
      onPress={() => node && onOpen(node)}
      hover={{ backgroundColor: '#f7faf5' }}
      style={[{ height, borderWidth: 1, borderColor: colors.border, borderRadius: 13, backgroundColor: colors.white, paddingLeft: 16, paddingRight: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>
      {icon ? <Icon name={icon} size={20} /> : null}
      <T numberOfLines={1} selectable={false} style={{ flex: 1 }}>
        {value}
      </T>
      <Icon name="down" size={20} />
    </Press>
  );
}

export function Check({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <Press role="checkbox" aria-checked={value} aria-label={label} disabled={disabled} onPress={() => onChange(!value)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32, alignSelf: 'flex-start' }}>
      <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: value ? colors.primary : '#9aaaa0', backgroundColor: value ? colors.primary : colors.white, alignItems: 'center', justifyContent: 'center' }}>
        {value ? <Icon name="check" size={16} color={colors.white} weight={2.2} /> : null}
      </View>
      <T selectable={false} style={{ flexShrink: 1 }}>
        {label}
      </T>
    </Press>
  );
}
