import { clamp, linePath, outlinePath, PAGE_H, PAGE_W, templatePrims, type PageElement } from '@frog/core';
import { memo, useEffect, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { primsOf } from '@/draw/PageThumb';
import { Prims, type ImageSource } from '@/draw/Prims';
import { preparePicture } from '@/lib/pictures.web';
import { complain } from '@/ui/overlay';
import type { Camera } from './camera';
import type { Editor, LiveStroke, Touch } from './editor';
import { openPaperMenu } from './paperMenu';
import { useDrawn, useEditor, usePage } from './useEditor';

export interface SurfaceProps {
  editor: Editor;
  camera: Camera;
  image: ImageSource;
}

const Drawn = memo(function Drawn({ el, image }: { el: PageElement; image: ImageSource }) {
  return (
    <g>
      <Prims prims={primsOf(el)} image={image} />
    </g>
  );
});

/** The paper in a browser. Everything on it is SVG, which stays sharp at every zoom. */
export function Surface({ editor, camera, image }: SurfaceProps) {
  const root = useRef<HTMLDivElement>(null);
  const live = useRef<SVGPathElement>(null);
  const page = usePage(editor);
  const elements = useDrawn(editor);
  const hidden = useEditor(editor, (s) => s.editing?.id);
  const paper = useMemo(() => templatePrims(page?.template ?? 'blank'), [page?.template]);
  // Animated styles only follow values they use by name, not through an object.
  const { tx, ty, scale } = camera;
  const place = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }] }));

  useEffect(() => listen(root.current!, editor, camera), [editor, camera]);

  useEffect(() => {
    editor.paintInk = (stroke) => paintInk(live.current, stroke);
    return () => {
      editor.paintInk = () => {};
    };
  }, [editor]);

  return (
    <div ref={root} data-testid="paper" style={{ position: 'absolute', inset: 0, overflow: 'hidden', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}>
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: PAGE_W, height: PAGE_H, backgroundColor: '#ffffff', borderRadius: 4, transformOrigin: '0 0' }, place]}>
        <svg width={PAGE_W} height={PAGE_H} viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} style={{ display: 'block', borderRadius: 4 }}>
          <Prims prims={paper} image={image} />
          {elements.map((el) => (el.id === hidden ? null : <Drawn key={el.id} el={el} image={image} />))}
          <path ref={live} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Animated.View>
    </div>
  );
}

function paintInk(path: SVGPathElement | null, stroke: LiveStroke | null): void {
  if (!path) return;
  if (!stroke) {
    path.setAttribute('d', '');
    return;
  }
  const outline = stroke.stride === 3;
  path.setAttribute('d', outline ? outlinePath(stroke.points, stroke.width) : linePath(stroke.points));
  path.setAttribute('fill', outline ? stroke.color : 'none');
  path.setAttribute('stroke', outline ? 'none' : stroke.color);
  path.setAttribute('stroke-width', String(stroke.width));
  path.style.mixBlendMode = stroke.tool === 'highlighter' ? 'multiply' : 'normal';
}

/** Turns mouse, pen, touch and wheel into presses for the editor and moves of the camera. */
function listen(root: HTMLElement, editor: Editor, camera: Camera): () => void {
  const fingers = new Map<number, { x: number; y: number }>();
  let mode: 'none' | 'tool' | 'pan' | 'pinch' = 'none';
  let active = -1;
  let last = { x: 0, y: 0, at: 0 };
  let start = { x: 0, y: 0 };
  let moved = false;
  let speed = { x: 0, y: 0 };
  let spread = { d: 1, x: 0, y: 0 };
  let space = false;
  let hold: ReturnType<typeof setTimeout> | null = null;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const touch = (e: PointerEvent): Touch => {
    const p = local(e);
    const kind = e.pointerType === 'pen' ? 'pen' : e.pointerType === 'touch' ? 'touch' : 'mouse';
    return { ...camera.toPage(p.x, p.y), kind, pressure: e.pressure || 0.5, shift: e.shiftKey, rubber: (e.buttons & 32) !== 0 };
  };
  const measure = () => {
    const [a, b] = [...fingers.values()];
    return { d: Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y)), x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
  };
  const unhold = () => {
    if (hold) clearTimeout(hold);
    hold = null;
  };
  const grab = (e: PointerEvent, next: typeof mode) => {
    mode = next;
    active = e.pointerId;
    const p = local(e);
    start = p;
    last = { ...p, at: e.timeStamp };
    speed = { x: 0, y: 0 };
    moved = false;
    if (next === 'pan') root.style.cursor = 'grabbing';
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 2) return;
    // Text boxes lose the cursor through the editor, not through the browser.
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    camera.stop();
    root.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, local(e));
      if (fingers.size === 2 && active !== -1) {
        unhold();
        if (mode === 'tool' || mode === 'pan') editor.cancel();
        mode = 'pinch';
        spread = measure();
        return;
      }
    }
    if (active !== -1) return;
    if (e.button === 1 || space) {
      grab(e, 'pan');
      return;
    }
    const t = touch(e);
    grab(e, editor.down(t));
    if (e.pointerType === 'touch' && editor.state.tool === 'select') {
      const at = { x: e.clientX, y: e.clientY };
      hold = setTimeout(() => {
        editor.cancel();
        mode = 'none';
        openPaperMenu(editor, at, t);
      }, 550);
    }
  };

  const move = (e: PointerEvent) => {
    if (active === -1) {
      if (e.pointerType !== 'touch') root.style.cursor = space ? 'grab' : editor.cursor(touch(e));
      return;
    }
    const p = local(e);
    if (mode === 'pinch' && fingers.has(e.pointerId)) {
      fingers.set(e.pointerId, p);
      if (fingers.size < 2) return;
      const next = measure();
      camera.pan(next.x - spread.x, next.y - spread.y);
      camera.zoomAt(next.d / spread.d, next.x, next.y);
      spread = next;
      return;
    }
    if (e.pointerId !== active) return;
    if (Math.hypot(p.x - start.x, p.y - start.y) > (e.pointerType === 'mouse' ? 3 : 8)) {
      moved = true;
      unhold();
    }
    if (mode === 'tool') {
      const samples = e.getCoalescedEvents?.() ?? [];
      editor.moves((samples.length ? samples : [e]).map(touch));
    } else if (mode === 'pan' && (moved || e.pointerType === 'mouse')) {
      const dt = Math.max(1, e.timeStamp - last.at);
      camera.pan(p.x - last.x, p.y - last.y);
      speed = { x: speed.x * 0.6 + ((p.x - last.x) / dt) * 400, y: speed.y * 0.6 + ((p.y - last.y) / dt) * 400 };
      last = { ...p, at: e.timeStamp };
    }
  };

  const up = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    unhold();
    if (mode === 'pinch') {
      // The finger that stays goes on moving the paper.
      const [rest] = fingers;
      if (rest) {
        mode = 'pan';
        active = rest[0];
        last = { ...rest[1], at: e.timeStamp };
        moved = true;
      } else {
        mode = 'none';
        active = -1;
      }
      return;
    }
    if (e.pointerId !== active) return;
    if (e.type === 'pointercancel') editor.cancel();
    // Drawn before the event ends, because phones only show their keyboard for a box that gets the cursor right away.
    else if (mode === 'tool' || mode === 'pan') flushSync(() => editor.up(touch(e), moved));
    if (mode === 'pan' && e.pointerType === 'touch' && moved && e.timeStamp - last.at < 60) camera.fling(speed.x, speed.y);
    mode = 'none';
    active = -1;
    if (e.pointerType !== 'touch') root.style.cursor = space ? 'grab' : editor.cursor(touch(e));
  };

  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    camera.stop();
    const unit = e.deltaMode === 1 ? 16 : 1;
    const p = local(e);
    if (e.ctrlKey || e.metaKey) camera.zoomAt(Math.exp(-clamp(e.deltaY * unit, -30, 30) * 0.01), p.x, p.y);
    else camera.pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit);
  };

  // Safari reports a pinch on a trackpad with its own events.
  let zoom = 1;
  const pinch = (e: Event) => {
    e.preventDefault();
    if (fingers.size) return;
    const g = e as Event & { scale: number; clientX: number; clientY: number };
    const p = local(g);
    if (e.type === 'gesturechange') camera.zoomAt(g.scale / zoom, p.x, p.y);
    zoom = e.type === 'gestureend' ? 1 : g.scale;
  };

  const menu = (e: MouseEvent) => {
    e.preventDefault();
    if (active !== -1) return;
    const p = local(e);
    openPaperMenu(editor, { x: e.clientX, y: e.clientY }, camera.toPage(p.x, p.y));
  };

  const over = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  };
  const drop = (e: DragEvent) => {
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    const p = local(e);
    const at = camera.toPage(p.x, p.y);
    void (async () => {
      for (const [i, file] of files.slice(0, 10).entries()) await editor.addPicture(await preparePicture(file), { x: at.x + i * 28, y: at.y + i * 28 });
    })().catch(complain);
  };

  const key = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || (e.target as HTMLElement).closest?.('input, textarea, [role="button"], [role="dialog"], [role="menu"]')) return;
    e.preventDefault();
    space = e.type === 'keydown';
    if (active === -1) root.style.cursor = space ? 'grab' : 'default';
  };

  // Without this, a browser takes a quick stroke for a flick and ignores the tap that follows it.
  root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  root.addEventListener('pointerdown', down);
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  root.addEventListener('wheel', wheel, { passive: false });
  root.addEventListener('contextmenu', menu);
  root.addEventListener('dragover', over);
  root.addEventListener('drop', drop);
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) root.addEventListener(name, pinch, { passive: false });
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', key);
  return () => {
    unhold();
    window.removeEventListener('keydown', key);
    window.removeEventListener('keyup', key);
    // The element goes away with its own listeners.
  };
}
