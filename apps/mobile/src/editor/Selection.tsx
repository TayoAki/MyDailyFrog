import { colors, selectionBounds, type Align, type FontName, type PageElement, type ShapeElement, type TextElement } from '@frog/core';
import { useRef } from 'react';
import { View, type ViewInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { Icon, type IconName } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import type { Camera } from './camera';
import { paletteFor, type Editor } from './editor';
import { handlesOf, refit } from './select';
import { useKeepFocus } from './keepFocus';
import { copySelection } from './paperMenu';
import { FONT_LABELS, openColors, Swatch, TEXT_SIZES, widthMenu } from './styles';
import { useEditor, useSelected } from './useEditor';

const LINE = '#2f7a5b';

/** Stays at a point of the page, but keeps its own size at every zoom. */
function Pin({ camera, x, y, size, children }: { camera: Camera; x: number; y: number; size: number; children: React.ReactNode }) {
  const { tx, ty, scale } = camera;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value + x * scale.value - size / 2 }, { translateY: ty.value + y * scale.value - size / 2 }] }), [x, y, size]);
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: size, height: size }, style]}>
      {children}
    </Animated.View>
  );
}

function Frame({ camera, box, pad, style }: { camera: Camera; box: { x: number; y: number; w: number; h: number }; pad: number; style: object }) {
  const { tx, ty, scale } = camera;
  const { x, y, w, h } = box;
  const place = useAnimatedStyle(
    () => ({
      left: tx.value + x * scale.value - pad,
      top: ty.value + y * scale.value - pad,
      width: w * scale.value + pad * 2,
      height: h * scale.value + pad * 2,
    }),
    [x, y, w, h, pad],
  );
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute' }, style, place]} />;
}

/** Outline, handles and the bar with what can be done to the selection. */
export function Selection({ editor, camera, tight }: { editor: Editor; camera: Camera; tight: boolean }) {
  const selected = useSelected(editor);
  const marquee = useEditor(editor, (s) => s.marquee);
  const busy = useEditor(editor, (s) => s.busy);
  const editing = useEditor(editor, (s) => s.editing !== null);
  const box = selectionBounds(selected);
  const line = selected.length === 1 && selected[0]!.type === 'shape' && (selected[0]!.shape === 'line' || selected[0]!.shape === 'arrow');
  return (
    <>
      {box && !editing ? (
        <>
          {line ? null : <Frame camera={camera} box={box} pad={3} style={{ borderWidth: 1.5, borderColor: LINE, borderRadius: 3 }} />}
          {marquee
            ? null
            : handlesOf(selected).map((h) => (
                <Pin key={h.id} camera={camera} x={h.x} y={h.y} size={14}>
                  <View
                    style={{
                      position: 'absolute',
                      left: h.id === 'e' || h.id === 'w' ? 4 : 1,
                      top: h.id === 'e' || h.id === 'w' ? -2 : 1,
                      width: h.id === 'e' || h.id === 'w' ? 6 : 12,
                      height: h.id === 'e' || h.id === 'w' ? 18 : 12,
                      borderRadius: 6,
                      borderWidth: 1.5,
                      borderColor: LINE,
                      backgroundColor: colors.white,
                    }}
                  />
                </Pin>
              ))}
        </>
      ) : null}
      {marquee ? <Frame camera={camera} box={marquee} pad={0} style={{ borderWidth: 1, borderColor: LINE, backgroundColor: 'rgba(47, 122, 91, 0.08)' }} /> : null}
      {box && !busy && !marquee ? <Bar editor={editor} camera={camera} selected={selected} box={box} tight={tight} /> : null}
    </>
  );
}

const ALIGNS: { value: Align; icon: IconName; label: string }[] = [
  { value: 'left', icon: 'alignLeft', label: 'Left' },
  { value: 'center', icon: 'alignCenter', label: 'Center' },
  { value: 'right', icon: 'alignRight', label: 'Right' },
];
const CLOSED = new Set(['rect', 'ellipse', 'triangle', 'diamond', 'star']);

const colorOf = (el: PageElement): string => (el.type === 'image' ? colors.ink : el.type === 'path' ? (el.stroke ?? el.fill ?? colors.ink) : el.color);

function Bar({ editor, camera, selected, box, tight }: { editor: Editor; camera: Camera; selected: PageElement[]; box: { x: number; y: number; w: number; h: number }; tight: boolean }) {
  const { tx, ty, scale, stage } = camera;
  const size = useSharedValue({ w: 0, h: 46 });
  const node = useRef<ViewInstance>(null);
  useKeepFocus(node);
  const { x, y, w, h } = box;
  const place = useAnimatedStyle(() => {
    const s = stage.value;
    const { w: bw, h: bh } = size.value;
    const left = Math.max(8, Math.min(s.w - bw - 8, tx.value + (x + w / 2) * scale.value - bw / 2));
    const above = ty.value + y * scale.value - bh - 16;
    const below = ty.value + (y + h) * scale.value + 16;
    // Above when it fits under the toolbar, else below, else over the selection.
    const top = above >= s.top - 8 ? above : below + bh <= s.h - s.bottom ? below : Math.max(s.top - 8, above);
    return { opacity: bw ? 1 : 0, transform: [{ translateX: left }, { translateY: top }] };
  }, [x, y, w, h]);

  const only = selected.length === 1 ? selected[0]! : null;
  const texts = selected.filter((el): el is TextElement => el.type === 'text');
  const allText = texts.length === selected.length;
  const allSticky = selected.every((el) => el.type === 'sticky');
  const inked = selected.filter((el) => el.type === 'stroke' || el.type === 'shape' || el.type === 'path');
  const shapes = selected.filter((el): el is ShapeElement => el.type === 'shape' && CLOSED.has(el.shape));
  const palette = paletteFor(selected);
  const colorful = selected.find((el) => el.type !== 'image');
  const first = texts[0];
  const restyle = (change: Partial<TextElement>) => editor.change((el) => (el.type === 'text' ? refit({ ...el, ...change }) : el));
  const sizeOf = only?.type === 'sticky' ? only.size : first?.size;

  return (
    <Animated.View
      ref={node}
      role="toolbar"
      aria-label="Selection"
      onLayout={(e) => (size.value = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={[
        {
          position: 'absolute',
          left: 0,
          top: 0,
          height: 46,
          borderRadius: 13,
          backgroundColor: colors.white,
          paddingHorizontal: 5,
          flexDirection: 'row',
          alignItems: 'center',
          gap: tight ? 0 : 2,
          boxShadow: '0 6px 22px rgba(16, 42, 32, 0.16), 0 0 0 1px rgba(16, 42, 32, 0.06)',
        },
        place,
      ]}>
      {colorful ? (
        <Tool tip="Colour" wide={42} onPress={(a) => openColors(a, palette, colorOf(colorful), (c) => editor.recolor(c))}>
          <Swatch color={colorOf(colorful)} size={21} />
        </Tool>
      ) : null}
      {shapes.length === selected.length ? (
        <Tool tip="Fill" onPress={(a) => openColors(a, 'sticky', shapes[0]!.fill ?? null, (fill) => editor.change((el) => (el.type === 'shape' ? { ...el, fill } : el)), () => editor.change((el) => (el.type === 'shape' ? { ...el, fill: undefined } : el)))}>
          <View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 1.8, borderColor: colors.ink, backgroundColor: shapes[0]!.fill ?? 'transparent' }} />
        </Tool>
      ) : null}
      {inked.length === selected.length ? (
        <Choice label={`${trim(inked[0]!.width)} px`} tip="Thickness" onPress={(a) => widthMenu(a, palette === 'highlighter' ? 'highlighter' : 'pen', inked[0]!.width, (width) => editor.change((el) => ('width' in el ? { ...el, width } : el)))} />
      ) : null}
      {allText && first ? (
        <Choice
          label={FONT_LABELS[first.font]}
          tip="Font"
          onPress={(a) => openMenu(a, (Object.keys(FONT_LABELS) as FontName[]).map((font) => ({ label: FONT_LABELS[font], checked: first.font === font, run: () => restyle({ font }) })))}
        />
      ) : null}
      {(allText || allSticky) && sizeOf ? (
        <Choice
          label={String(Math.round(sizeOf))}
          tip="Text size"
          onPress={(a) =>
            openMenu(
              a,
              TEXT_SIZES.map((s) => ({ label: s.name, hint: String(s.size), checked: Math.round(sizeOf) === s.size, run: () => editor.change((el) => (el.type === 'text' ? refit({ ...el, size: s.size }) : el.type === 'sticky' ? { ...el, size: s.size } : el)) })),
            )
          }
        />
      ) : null}
      {allText && first ? (
        <>
          {first.font === 'serif' ? null : (
            <Tool tip="Bold" on={first.weight === 700} onPress={() => restyle({ weight: first.weight === 700 ? 400 : 700 })}>
              <Icon name="bold" size={20} />
            </Tool>
          )}
          <Tool
            tip="Align"
            onPress={(a) => openMenu(a, ALIGNS.map((o) => ({ label: o.label, icon: o.icon, checked: (first.align ?? 'left') === o.value, run: () => restyle({ align: o.value === 'left' ? undefined : o.value }) })))}>
            <Icon name={ALIGNS.find((o) => o.value === (first.align ?? 'left'))!.icon} size={20} />
          </Tool>
        </>
      ) : null}
      {only?.type === 'text' && only.link ? (
        <Tool tip="Open the source" onPress={() => editor.openLink(only.link!)}>
          <Icon name="external" size={20} />
        </Tool>
      ) : null}
      <View style={{ width: 1, height: 24, backgroundColor: '#e1e7df', marginHorizontal: 3 }} />
      <Tool tip="Duplicate" onPress={() => editor.duplicate()}>
        <Icon name="copy" size={20} />
      </Tool>
      <Tool tip="Delete" onPress={() => editor.remove()}>
        <Icon name="trash" size={20} />
      </Tool>
      <Tool
        tip="More"
        onPress={(a) =>
          openMenu(
            a,
            [
              { label: 'Bring to front', icon: 'front', run: () => editor.restack('front') },
              { label: 'Send to back', icon: 'back', run: () => editor.restack('back') },
              selected.length > 1 && { label: editor.grouped ? 'Ungroup' : 'Group', icon: 'shapes', run: () => editor.toggleGroup() },
              'divider',
              { label: 'Copy', icon: 'copy', run: () => copySelection(editor) },
              { label: 'Cut', icon: 'close', run: () => copySelection(editor, true) },
            ],
            { align: 'end' },
          )
        }>
        <Icon name="more" size={20} />
      </Tool>
    </Animated.View>
  );
}

const trim = (n: number) => String(Math.round(n * 10) / 10);

function Tool({ tip, on, wide = 38, onPress, children }: { tip: string; on?: boolean; wide?: number; onPress: (anchor: ViewInstance) => void; children: React.ReactNode }) {
  const node = useRef<ViewInstance>(null);
  return (
    <Press ref={node} tip={tip} aria-selected={on} onPress={() => onPress(node.current!)} hover={{ backgroundColor: '#eef4e9' }} style={{ width: wide, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.mint : 'transparent' }}>
      {children}
    </Press>
  );
}

function Choice({ label, tip, onPress }: { label: string; tip: string; onPress: (anchor: ViewInstance) => void }) {
  const node = useRef<ViewInstance>(null);
  return (
    <Press ref={node} tip={tip} aria-label={`${tip}: ${label}`} onPress={() => onPress(node.current!)} hover={{ backgroundColor: '#eef4e9' }} style={{ height: 38, borderRadius: 9, paddingLeft: 9, paddingRight: 5, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <T size={15} selectable={false}>
        {label}
      </T>
      <Icon name="down" size={17} />
    </Press>
  );
}
