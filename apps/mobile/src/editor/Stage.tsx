import { colors } from '@frog/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, View, type ViewInstance, type ViewStyle } from 'react-native';
import { useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { imagesOf } from '@/draw/images';
import { useBook } from '@/data/useNotebook';
import { Icon } from '@/ui/Icon';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import type { Camera } from './camera';
import type { Editor } from './editor';
import { Selection } from './Selection';
import { Surface } from './Surface';
import { TextBox } from './TextBox';
import { Toolbar, TOOLBAR_WIDTH } from './Toolbar';
import { usePage } from './useEditor';
import { useKeyboardRoom } from './keyboard';
import { clampView, homeView, type Stage as Area } from './view';

/** A browser scrolls to the cursor by itself, unless there is nothing it could scroll. The camera follows it instead. */
const STAGE = { flex: 1, backgroundColor: colors.desk, overflow: Platform.OS === 'web' ? 'clip' : 'hidden' } as ViewStyle;

/** Where the page lies, with the tools that float above it. */
export function Stage({ editor, camera, compact }: { editor: Editor; camera: Camera; compact: boolean }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const page = usePage(editor);
  const canEdit = useBook(editor.notebook, (s) => (s.summary?.role ?? 'viewer') !== 'viewer' && !s.summary?.trashedAt);
  const bar = canEdit && !compact;
  const image = useMemo(() => imagesOf(editor.notebook.remote), [editor]);
  useCamera(editor, camera, page?.id ?? null, page?.template ?? 'blank', size, bar ? 101 : compact ? 14 : 40, compact ? 24 : 60);
  const node = useRef<ViewInstance>(null);
  useKeyboardRoom(editor, camera, node);
  return (
    <View
      ref={node}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
      }}
      style={STAGE}>
      {size ? (
        <>
          <Surface editor={editor} camera={camera} image={image} />
          <Selection editor={editor} camera={camera} tight={compact} />
          <TextBox editor={editor} camera={camera} />
          {bar ? (
            <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 21, alignItems: 'center' }}>
              <Toolbar editor={editor} room={Math.min(TOOLBAR_WIDTH, size.w - 24)} />
            </View>
          ) : null}
          <Zoom camera={camera} bottom={compact ? 12 : 20} />
        </>
      ) : null}
    </View>
  );
}

/** Shows a page from its start, and keeps the place when the room for it changes. */
function useCamera(editor: Editor, camera: Camera, pageId: string | null, template: string, size: { w: number; h: number } | null, top: number, bottom: number): void {
  const last = useRef<{ pageId: string | null; stage: Area } | null>(null);
  useLayoutEffect(() => {
    if (!size || !pageId) return;
    const stage: Area = { ...size, top, bottom };
    const home = homeView(stage, template, editor.elements);
    const before = last.current;
    const kept = camera.home;
    last.current = { pageId, stage };
    camera.stage.value = stage;
    camera.home = home;
    camera.least.value = Math.min(0.5, home.scale * 0.6);
    if (before?.pageId !== pageId) {
      camera.stop();
      camera.jump(home);
      return;
    }
    if (before.stage.w === stage.w && before.stage.h === stage.h && before.stage.top === top) return;
    const v = camera.view;
    const untouched = Math.abs(v.scale - kept.scale) < 0.004;
    const next = untouched ? { tx: home.tx, ty: top + ((v.ty - before.stage.top) * home.scale) / v.scale, scale: home.scale } : { ...v, tx: v.tx + (stage.w - before.stage.w) / 2 };
    camera.glide(clampView(next, stage));
  }, [editor, camera, pageId, template, size, top, bottom]);

  useEffect(() => {
    editor.reveal = (box, whole) => camera.reveal(box, whole);
    editor.middle = () => camera.middle();
  }, [editor, camera]);
}

/** Appears once the page is not at its usual size, and leads back to it. */
function Zoom({ camera, bottom }: { camera: Camera; bottom: number }) {
  const [percent, setPercent] = useState(100);
  const { scale } = camera;
  useAnimatedReaction(
    () => Math.round(scale.value * 100),
    (now, before) => {
      if (now !== before) scheduleOnRN(setPercent, now);
    },
  );
  if (Math.abs(percent - Math.round(camera.home.scale * 100)) < 2) return null;
  return (
    <Press
      tip="Back to the usual size"
      onPress={() => camera.glide(clampView({ ...camera.home, ty: camera.stage.value.top + ((camera.ty.value - camera.stage.value.top) * camera.home.scale) / camera.scale.value }, camera.stage.value))}
      hover={{ backgroundColor: '#f3f7f0' }}
      style={{ position: 'absolute', right: 16, bottom, height: 38, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.white, boxShadow: '0 2px 10px rgba(16, 42, 32, 0.1)' }}>
      <Icon name="fit" size={18} />
      <T size={14} bold selectable={false}>
        {percent}%
      </T>
    </Press>
  );
}
