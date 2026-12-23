import { colors, lineHeight, STICKY_PAD } from '@frog/core';
import { useEffect, useRef, useState } from 'react';
import { Platform, TextInput, View, type TextInputInstance } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { family } from '@/lib/family';
import { useOverlays } from '@/ui/overlay';
import type { Camera } from './camera';
import type { Editor, Writable } from './editor';
import { widest } from './select';
import { useEditor } from './useEditor';

const web = Platform.OS === 'web';

/** The text box or note with the cursor in it, laid exactly over the place where it is drawn. */
export function TextBox({ editor, camera }: { editor: Editor; camera: Camera }) {
  const el = useEditor(editor, (s) => s.editing);
  return el ? <Box key={el.id} editor={editor} camera={camera} el={el} /> : null;
}

function Box({ editor, camera, el }: { editor: Editor; camera: Camera; el: Writable }) {
  const input = useRef<TextInputInstance>(null);
  // Text is laid out at the zoom of this moment. Zooming on from here only stretches it.
  const [k] = useState(() => camera.scale.value);
  const [text, setText] = useState(el.text);
  const { tx, ty, scale } = camera;
  const { x, y } = el;
  const place = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value + x * scale.value }, { translateY: ty.value + y * scale.value }, { scale: scale.value / k }] }), [x, y, k]);

  const sticky = el.type === 'sticky';
  const font = sticky ? 'hand' : el.font;
  const pad = sticky ? STICKY_PAD : 0;
  // Room on the right, so a growing line never wraps before the box has grown with it.
  const spare = !sticky && el.auto && (!el.align || el.align === 'left') ? 1 + Math.min(el.size * 2, widest(el) - el.w) * k : 1;
  // An empty box is as wide as its hint.
  const hint = sticky || text ? 0 : Math.max(0, el.size * 4.2 - el.w) * k;

  useEffect(() => {
    if (!web) {
      input.current?.focus();
      return;
    }
    const node = input.current as unknown as HTMLTextAreaElement;
    node.focus({ preventScroll: true });
    node.setSelectionRange(node.value.length, node.value.length);
  }, []);

  const blurred = () => {
    // A menu for this text took the cursor and gives it back. Another window did not take it at all.
    if (useOverlays.getState().layers.length) return;
    if (web && document.activeElement === (input.current as unknown)) return;
    if (editor.state.editing?.id === el.id) editor.finish();
  };

  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: el.w * k, height: el.h * k, transformOrigin: '0 0' }, place]}>
      <View style={{ flex: 1, transform: el.rot ? [{ rotate: `${el.rot}deg` }] : undefined, backgroundColor: sticky ? el.color : undefined, borderRadius: 3 }}>
        {sticky ? null : <View pointerEvents="none" style={{ position: 'absolute', left: -6, top: -4, right: -6 - hint, bottom: -4, borderWidth: 1.5, borderColor: '#2f7a5b', borderRadius: 6, borderStyle: 'dashed' }} />}
        <TextInput
          ref={input}
          id="writing"
          aria-label={sticky ? 'Sticky note' : 'Text'}
          multiline
          scrollEnabled={false}
          value={text}
          onChangeText={(value) => {
            setText(value);
            editor.type(value);
          }}
          onSelectionChange={(e) => {
            editor.caret = e.nativeEvent.selection.end;
            editor.follow();
          }}
          onBlur={blurred}
          maxLength={20_000}
          allowFontScaling={false}
          selectionColor={web ? undefined : colors.primary}
          placeholder={sticky ? 'Write a note' : 'Type here'}
          placeholderTextColor="rgba(25, 58, 48, 0.4)"
          style={{
            position: 'absolute',
            left: pad * k,
            top: (sticky ? pad - 4 : 0) * k,
            width: (el.w - pad * 2) * k + spare + hint,
            height: (el.h - (sticky ? pad * 2 - 8 : 0)) * k + 4,
            padding: 0,
            margin: 0,
            borderWidth: 0,
            outlineWidth: 0,
            overflow: 'hidden',
            backgroundColor: 'transparent',
            textAlignVertical: 'top',
            includeFontPadding: false,
            fontFamily: family(font, sticky ? 400 : el.weight),
            fontSize: el.size * k,
            lineHeight: lineHeight(font, el.size) * k,
            color: sticky ? colors.ink : el.color,
            textAlign: sticky ? 'left' : (el.align ?? 'left'),
          }}
        />
      </View>
    </Animated.View>
  );
}
