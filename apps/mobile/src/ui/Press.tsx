import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native';

export interface PressProps extends Omit<PressableProps, 'style' | 'children'> {
  style?: StyleProp<ViewStyle>;
  /** Added while a mouse is over it. */
  hover?: StyleProp<ViewStyle>;
  /** Shown when a mouse rests on it, and read out by screen readers. */
  tip?: string;
  children?: ReactNode;
  ref?: Ref<ViewInstance>;
}

/** Anything that can be pressed. */
export function Press({ style, hover, tip, children, disabled, ref, ...rest }: PressProps) {
  const [over, setOver] = useState(false);
  const own = useRef<ViewInstance | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web' && own.current && tip) (own.current as unknown as HTMLElement).title = tip;
  }, [tip]);
  return (
    <Pressable
      role="button"
      aria-label={tip}
      disabled={disabled}
      {...rest}
      ref={(node) => {
        own.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      onHoverIn={() => setOver(true)}
      onHoverOut={() => setOver(false)}
      style={({ pressed }) => [{ cursor: disabled ? 'auto' : 'pointer', opacity: disabled ? 0.45 : pressed ? 0.72 : 1 }, style, over && !disabled ? hover : null]}>
      {children}
    </Pressable>
  );
}
