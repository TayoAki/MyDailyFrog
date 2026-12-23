import { colors } from '@frog/core';
import { useState, type ReactNode, type Ref } from 'react';
import { Platform, TextInput, View, type StyleProp, type TextInputInstance, type TextInputProps, type TextStyle, type ViewInstance, type ViewStyle } from 'react-native';
import { family } from '@/lib/family';
import { Icon, type IconName } from './Icon';
import { Press } from './Press';
import { T } from './Text';

const web = Platform.OS === 'web';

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
  /** Has several lines and gets taller with them, up to this height. */
  grow?: number;
  ref?: Ref<TextInputInstance>;
}

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

/** Phones zoom in on inputs with small text, so it is never below 16. */
export function Input({ name, icon, after, box, invalid, style, grow, multiline = grow !== undefined, onFocus, onBlur, selectTextOnFocus, ...rest }: InputProps) {
  const [focused, setFocused] = useState(false);
  const look: StyleProp<TextStyle> = [
    { minHeight: 46, paddingHorizontal: icon ? 10 : 16, paddingVertical: multiline ? 11.5 : 0, fontFamily: family('sans'), fontSize: 16, lineHeight: multiline ? 23 : undefined, color: colors.ink },
    style,
  ];
  const field = (
    <TextInput
      aria-label={name}
      placeholderTextColor="#7d8d84"
      maxFontSizeMultiplier={1.25}
      {...rest}
      multiline={multiline}
      selectTextOnFocus={selectTextOnFocus && !web}
      onFocus={(e) => {
        setFocused(true);
        // In a browser this would otherwise happen a moment later, over what was typed by then.
        if (web && selectTextOnFocus) (e.target as unknown as HTMLInputElement).select();
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={[{ flex: 1, minWidth: 0, textAlignVertical: multiline && !grow ? 'top' : 'center', outlineWidth: 0, maxHeight: grow }, look, grow && web ? FILL : null]}
    />
  );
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
      {grow && web ? (
        // A text field in a browser keeps its height. The same words behind it make the room.
        <View style={{ flex: 1, minWidth: 0, maxHeight: grow }}>
          <T aria-hidden selectable={false} style={[look, { opacity: 0 }]}>
            {`${rest.value || (rest.placeholder ?? '')}\u200b`}
          </T>
          {field}
        </View>
      ) : (
        field
      )}
      {after}
    </View>
  );
}

/** Looks like a field, opens a menu. With `expanded` it opens something below itself instead. `label` shows its name inside. */
export function Select({ name, value, label, onOpen, icon, height = 48, style, disabled, expanded }: { name: string; value: string; label?: boolean; onOpen: (anchor: ViewInstance) => void; icon?: IconName; height?: number; style?: StyleProp<ViewStyle>; disabled?: boolean; expanded?: boolean }) {
  const [node, setNode] = useState<ViewInstance | null>(null);
  return (
    <Press
      ref={setNode}
      aria-label={`${name}: ${value}`}
      aria-haspopup={web && expanded === undefined ? 'menu' : undefined}
      aria-expanded={expanded}
      disabled={disabled}
      onPress={() => node && onOpen(node)}
      hover={{ backgroundColor: '#f7faf5' }}
      style={[{ minHeight: height, borderWidth: 1, borderColor: colors.border, borderRadius: 13, backgroundColor: colors.white, paddingLeft: 16, paddingRight: 12, paddingVertical: 5, flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>
      {icon ? <Icon name={icon} size={20} /> : null}
      <T bold={label} line={22} numberOfLines={2} selectable={false} style={{ flex: 1 }}>
        {label ? `${name} ${value}` : value}
      </T>
      <Icon name={expanded ? 'up' : 'down'} size={20} />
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

/** Turns something on or off straight away. */
export function Toggle({ name, value, onChange, disabled }: { name: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <Press role="switch" aria-checked={value} tip={name} disabled={disabled} hitSlop={8} onPress={() => onChange(!value)} style={{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: value ? colors.primary : '#b9c6bd', alignItems: value ? 'flex-end' : 'flex-start' }}>
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors.white }} />
    </Press>
  );
}
