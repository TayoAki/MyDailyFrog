import { colors } from '@frog/core';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Platform, Pressable, View, type ViewInstance } from 'react-native';
import Animated, { FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useInsets } from '@/lib/insets';
import { useCovered } from '@/lib/keyboard';
import { useLayout } from '@/lib/layout';
import { Behind } from './Behind';
import { useFeet } from './foot';
import { Icon } from './Icon';
import { closeLayer, hideToast, useOverlays, type Layer } from './overlay';
import { Press } from './Press';
import { T } from './Text';

const web = Platform.OS === 'web';

/**
 * How things come up. These are CSS animations, because "entering" of Reanimated hides a view until the animation runs:
 * a browser does not give the keyboard to something hidden, and on Android a dialog that renders again right away stays hidden.
 */
const RISE = { animationName: { from: { opacity: 0, transform: [{ translateY: 18 }] }, to: { opacity: 1, transform: [{ translateY: 0 }] } }, animationDuration: 200, animationTimingFunction: 'ease-out' } as const;
const FADE = { animationName: { from: { opacity: 0 }, to: { opacity: 1 } }, animationDuration: 150 } as const;
const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

/** Open menus, with what had the keyboard before them. */
const menus = new Map<HTMLElement, HTMLElement | null>();

/** Keeps the keyboard inside the topmost layer in a browser, and gives focus back afterwards. */
function useFocusTrap(node: React.RefObject<ViewInstance | null>, top: boolean, kind: Layer['kind']): void {
  // Asked while rendering, because a field with autoFocus takes the keyboard right after.
  const [before] = useState(() => {
    if (!web) return null;
    const now = document.activeElement as HTMLElement | null;
    // A dialog opened from a menu goes back to where the menu came from.
    for (const [menu, origin] of menus) if (menu.contains(now)) return origin;
    return now;
  });
  useEffect(() => {
    const box = node.current as unknown as HTMLElement | null;
    if (!web || !box) return;
    if (kind === 'menu') menus.set(box, before);
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });
    return () => {
      menus.delete(box);
      const now = document.activeElement;
      // The dialog that this menu opened may have the keyboard by now.
      if (now && now !== document.body && !box.contains(now)) return;
      if (before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
    };
  }, [node, kind, before]);
  useEffect(() => {
    if (!web || !top) return;
    const box = node.current as unknown as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (!box || e.defaultPrevented) return;
      const stops = [...box.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select, [tabindex="0"]')].filter((el) => el.offsetParent !== null && el.getAttribute('aria-disabled') !== 'true');
      if (!stops.length) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const arrow = kind === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !(document.activeElement instanceof HTMLInputElement);
      if (e.key !== 'Tab' && !arrow) return;
      const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
      const next = back ? (at <= 0 ? stops.length - 1 : at - 1) : at === stops.length - 1 ? 0 : at + 1;
      if (arrow || at === -1 || (back ? at === 0 : at === stops.length - 1)) {
        e.preventDefault();
        stops[next]!.focus();
      }
    };
    // Text fields keep their key events to themselves, so this listens on the way down to them.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [node, top, kind]);
}

function DialogLayer({ layer, top }: { layer: Layer; top: boolean }) {
  const { compact, height } = useLayout();
  const insets = useInsets();
  const covered = useCovered();
  const box = useRef<ViewInstance>(null);
  const still = useReducedMotion();
  useFocusTrap(box, top, 'dialog');
  const close = () => closeLayer(layer.id);
  return (
    <View style={FILL} aria-modal aria-hidden={!web && !top} accessibilityViewIsModal onAccessibilityEscape={close} role="dialog">
      <Animated.View exiting={FadeOut.duration(120)} style={[FILL, { backgroundColor: colors.veil }, still ? null : FADE]}>
        <Pressable style={{ flex: 1 }} onPress={() => !layer.locked && close()} aria-label="Close" tabIndex={-1} />
      </Animated.View>
      <View pointerEvents="box-none" style={{ flex: 1, justifyContent: compact ? 'flex-end' : 'center', alignItems: 'center', paddingBottom: covered }}>
        <Animated.View exiting={FadeOut.duration(100)} pointerEvents="box-none" style={[{ width: '100%', alignItems: 'center' }, still ? null : RISE]}>
          <View
            ref={box}
            tabIndex={-1}
            style={{
              width: compact ? '100%' : 'auto',
              maxWidth: '100%',
              maxHeight: height - covered - (compact ? insets.top + 24 : 48),
              backgroundColor: colors.white,
              borderRadius: 26,
              borderBottomLeftRadius: compact ? 0 : 26,
              borderBottomRightRadius: compact ? 0 : 26,
              paddingBottom: compact && !covered ? insets.bottom : 0,
              overflow: 'hidden',
              outlineWidth: 0,
              boxShadow: '0 24px 60px rgba(16, 42, 32, 0.22)',
            }}>
            {layer.content(close)}
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

function MenuLayer({ layer, top }: { layer: Layer; top: boolean }) {
  const { width, height } = useLayout();
  const insets = useInsets();
  const covered = useCovered();
  const box = useRef<ViewInstance>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // It stays on the side where it was, also when there is less in it later.
  const fit = (w: number, h: number) => setSize((s) => ({ w, h: Math.max(h, s?.h ?? 0) }));
  useFocusTrap(box, top, 'menu');
  const [before] = useState(width);
  useEffect(() => {
    // Somebody turned the phone, and what the menu points at is somewhere else now. The height does not count: in the
    // browser of a phone it also changes with the on-screen keyboard.
    if (width !== before) closeLayer(layer.id);
  }, [width, before, layer.id]);
  const a = layer.anchor!;
  const edge = 10;
  const room = { below: height - (covered || insets.bottom) - edge - (a.y + a.h + 6), above: a.y - 6 - insets.top - edge };
  const wanted = size?.h ?? 0;
  const below = wanted <= room.below || room.below >= room.above;
  // At first it may be as high as it likes, to find out where it fits.
  const maxHeight = Math.max(160, !size ? Math.max(room.below, room.above) : below ? room.below : room.above);
  const w = size?.w ?? layer.width ?? 240;
  const left = Math.max(edge + insets.left, Math.min(width - insets.right - edge - w, layer.align === 'end' ? a.x + a.w - w : a.x));
  useLayoutEffect(() => {
    // Measured before the first paint in a browser, so the menu does not jump.
    box.current?.measure((_x, _y, mw, mh) => fit(mw, mh));
  }, []);
  return (
    <View style={FILL} aria-hidden={!web && !top} accessibilityViewIsModal onAccessibilityEscape={() => closeLayer(layer.id)}>
      <Pressable style={FILL} onPress={() => closeLayer(layer.id)} aria-label="Close" tabIndex={-1} />
      <View
        ref={box}
        tabIndex={-1}
        {...(layer.name ? ({ role: 'dialog', 'aria-label': layer.name } as const) : null)}
        onLayout={(e) => fit(e.nativeEvent.layout.width, e.nativeEvent.layout.height)}
        style={{
          position: 'absolute',
          left,
          ...(below ? { top: a.y + a.h + 6 } : { bottom: height - a.y + 6 }),
          width: layer.width,
          minWidth: 180,
          maxWidth: width - edge * 2,
          maxHeight,
          opacity: size ? 1 : 0,
          backgroundColor: colors.white,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: '#dce4da',
          boxShadow: '0 12px 34px rgba(16, 42, 32, 0.18)',
          overflow: 'hidden',
          outlineWidth: 0,
        }}>
        {layer.content(() => closeLayer(layer.id))}
      </View>
    </View>
  );
}

/** The screens. In a browser a dialog keeps the focus by itself, and gives it back to them. */
export function Screens({ children }: { children: ReactNode }) {
  const covered = useOverlays((s) => s.layers.length > 0);
  return <Behind hidden={!web && covered}>{children}</Behind>;
}

/** Everything that floats above the screens. Rendered once, at the root. */
export function Overlays() {
  const layers = useOverlays((s) => s.layers);
  const toasts = useOverlays((s) => s.toasts);
  const foot = useFeet();
  const { width } = useLayout();
  const insets = useInsets();
  const covered = useCovered();
  const still = useReducedMotion();
  const top = layers.at(-1);

  useEffect(() => {
    if (!top) return;
    const close = () => {
      if (!top.locked) closeLayer(top.id);
      return true;
    };
    if (!web) {
      const back = BackHandler.addEventListener('hardwareBackPress', close);
      return () => back.remove();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [top]);

  return (
    <>
      {layers.map((l) => (l.kind === 'dialog' ? <DialogLayer key={l.id} layer={l} top={l === top} /> : <MenuLayer key={l.id} layer={l} top={l === top} />))}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: covered ? covered + 22 : insets.bottom + (foot ? foot + 14 : 22), alignItems: 'center', gap: 10 }} aria-live="polite">
        {toasts.map((t) => (
          // On phones, long words would otherwise make it wider than the screen.
          <Animated.View key={t.key} exiting={FadeOut.duration(140)} style={[{ maxWidth: Math.min(520, width - insets.left - insets.right - 32) }, still ? null : RISE]}>
            <View
              role={t.tone === 'error' ? 'alert' : 'status'}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.ink, borderRadius: 14, paddingLeft: 16, paddingRight: 8, minHeight: 48, boxShadow: '0 10px 30px rgba(16, 42, 32, 0.28)' }}>
              {t.tone === 'error' ? <Icon name="warning" size={20} color="#ffc9b5" /> : null}
              <T size={15} line={21} color={colors.white} style={{ flexShrink: 1, paddingVertical: 12 }}>
                {t.text}
              </T>
              {t.action ? (
                <Press
                  onPress={() => {
                    hideToast(t.id);
                    t.action!.run();
                  }}
                  style={{ paddingHorizontal: 12, height: 36, justifyContent: 'center', borderRadius: 10 }}
                  hover={{ backgroundColor: 'rgba(255, 255, 255, 0.12)' }}>
                  <T bold size={15} color="#c8ecad">
                    {t.action.label}
                  </T>
                </Press>
              ) : null}
              <Press tip="Dismiss" onPress={() => hideToast(t.id)} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="close" size={18} color="#a9bdb2" />
              </Press>
            </View>
          </Animated.View>
        ))}
      </View>
    </>
  );
}
