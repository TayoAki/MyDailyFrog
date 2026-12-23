import type { Point } from '@frog/core';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef } from 'react';
import { PointerType, usePanGesture, type PanGestureConfig } from 'react-native-gesture-handler';
import { cancelAnimation, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useBook } from '@/data/useNotebook';
import { fling, type Camera } from './camera';
import type { Editor, Touch } from './editor';
import type { useInk } from './ink';
import { openPaperMenu } from './paperMenu';
import { useTools } from './tools';
import { useEditor } from './useEditor';
import { clampView, zoomView } from './view';

const LONG_PRESS = 550;

/** What is going on with the fingers on the paper. Lives on the UI thread. */
interface Press {
  /** Counts presses, so an answer that comes too late is recognised. */
  n: number;
  /** `ask` waits for the editor to say whether the press moves the paper or something on it. */
  mode: 'new' | 'ask' | 'tool' | 'pan' | 'ink' | 'pinch' | 'over';
  kind: Touch['kind'];
  finger: number;
  x: number;
  y: number;
  /** Where the finger landed, on the paper and in the window. */
  from: Point;
  window: Point;
  moved: boolean;
  /** How fast the paper goes, and since when. */
  vx: number;
  vy: number;
  at: number;
  /** How far two fingers are apart. */
  spread: number;
}

/** What the tool does with a press, known in advance so the first dot of a stroke is not late. */
interface Brush {
  canEdit: boolean;
  /** The pen or the highlighter. */
  ink: { tool: 'pen' | 'highlighter'; color: string; width: number } | null;
  /** One of the tools with which a finger only draws when it may. */
  draws: boolean;
  finger: boolean;
}

interface Spot {
  id: number;
  x: number;
  y: number;
}

/** Turns fingers and pens on the paper into strokes, presses for the editor and moves of the camera. */
export function usePresses(editor: Editor, camera: Camera, ink: ReturnType<typeof useInk>) {
  const press = useSharedValue<Press | null>(null);
  /** What touched the paper. Said separately from where. */
  const landed = useSharedValue<{ kind: Touch['kind']; pressure: number } | null>(null);
  const count = useSharedValue(0);

  const tool = useEditor(editor, (s) => s.tool);
  const canEdit = useBook(editor.notebook, () => editor.notebook.canEdit);
  const { pen, highlighter, finger } = useTools();
  const brush = useSharedValue<Brush>({ canEdit: false, ink: null, draws: false, finger: true });
  useEffect(() => {
    const of = tool === 'pen' ? pen : tool === 'highlighter' ? highlighter : null;
    brush.value = {
      canEdit,
      ink: of && { tool: tool as 'pen' | 'highlighter', color: of.colors[of.at] ?? of.colors[0]!, width: of.width },
      draws: of !== null || tool === 'eraser',
      finger,
    };
  }, [brush, canEdit, tool, pen, highlighter, finger]);

  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(hold.current ?? undefined), []);

  // The part that talks to the editor.
  const say = useMemo(() => {
    const unhold = () => {
      if (hold.current) clearTimeout(hold.current);
      hold.current = null;
    };
    return {
      down: (n: number, t: Touch, zoom: number, window: Point) => {
        unhold();
        camera.zoom = zoom;
        const mode = editor.down(t);
        scheduleOnUI(() => {
          'worklet';
          const p = press.value;
          if (p && p.n === n && p.mode === 'ask') p.mode = mode;
        });
        if (t.kind !== 'touch' || editor.state.tool !== 'select') return;
        hold.current = setTimeout(() => {
          editor.cancel();
          scheduleOnUI(() => {
            'worklet';
            const p = press.value;
            if (p && p.n === n) p.mode = 'over';
          });
          void Haptics.selectionAsync().catch(() => {});
          openPaperMenu(editor, window, t);
        }, LONG_PRESS);
      },
      move: (t: Touch) => editor.moves([t]),
      slid: unhold,
      up: (t: Touch, moved: boolean) => {
        unhold();
        editor.up(t, moved);
      },
      cancel: () => {
        unhold();
        editor.cancel();
      },
    };
  }, [editor, camera, press]);

  const config = useMemo((): PanGestureConfig => {
    // Worklets only follow shared values they use by name, not through an object.
    const { tx, ty, scale, stage, least } = camera;
    const { start, add, harder, end, stop } = ink;
    const { down, move, slid, up, cancel } = say;
    const onPage = (x: number, y: number): Point => {
      'worklet';
      return { x: (x - tx.value) / scale.value, y: (y - ty.value) / scale.value };
    };
    const touch = (p: Press, pressure = 0.5): Touch => {
      'worklet';
      return { ...onPage(p.x, p.y), kind: p.kind, pressure };
    };
    /** Ends whatever is going on without finishing it. */
    const drop = (p: Press) => {
      'worklet';
      if (p.mode === 'ink') stop();
      else if (p.mode === 'ask' || p.mode === 'tool' || p.mode === 'pan') scheduleOnRN(cancel);
    };
    const begin = (p: Press, kind: Touch['kind'], pressure: number) => {
      'worklet';
      p.kind = kind;
      const b = brush.value;
      const draws = kind !== 'touch' || b.finger;
      const at = onPage(p.x, p.y);
      if (b.canEdit && b.ink && draws) {
        p.mode = 'ink';
        start(b.ink.tool, b.ink.color, b.ink.width, b.ink.tool === 'pen' && kind === 'pen' ? 3 : 2, at.x, at.y, pressure);
        return;
      }
      // When only the paper can move, it follows the finger at once.
      p.mode = !b.canEdit || (b.draws && !draws) ? 'pan' : 'ask';
      scheduleOnRN(down, p.n, touch(p, pressure), scale.value, p.window);
    };
    const land = (t: Spot & { absoluteX: number; absoluteY: number }): Press => {
      'worklet';
      count.value += 1;
      const p: Press = { n: count.value, mode: 'new', kind: 'touch', finger: t.id, x: t.x, y: t.y, from: { x: t.x, y: t.y }, window: { x: t.absoluteX, y: t.absoluteY }, moved: false, vx: 0, vy: 0, at: Date.now(), spread: 1 };
      press.value = p;
      return p;
    };
    const shift = (dx: number, dy: number) => {
      'worklet';
      const v = clampView({ tx: tx.value + dx, ty: ty.value + dy, scale: scale.value }, stage.value);
      tx.value = v.tx;
      ty.value = v.ty;
    };
    /** Moves the paper with a finger, and remembers how fast that was. */
    const slide = (p: Press, dx: number, dy: number) => {
      'worklet';
      const now = Date.now();
      const dt = Math.max(4, now - p.at);
      p.at = now;
      p.vx = p.vx * 0.6 + (dx / dt) * 400;
      p.vy = p.vy * 0.6 + (dy / dt) * 400;
      shift(dx, dy);
    };
    const pinch = (p: Press, a: Spot, b: Spot) => {
      'worklet';
      const spread = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      if (p.mode === 'pinch') {
        slide(p, x - p.x, y - p.y);
        const v = zoomView({ tx: tx.value, ty: ty.value, scale: scale.value }, (scale.value * spread) / p.spread, x, y, stage.value, least.value);
        tx.value = v.tx;
        ty.value = v.ty;
        scale.value = v.scale;
      }
      p.mode = 'pinch';
      p.spread = spread;
      p.x = x;
      p.y = y;
    };
    const follow = (p: Press, t: Spot) => {
      'worklet';
      const dx = t.x - p.x;
      const dy = t.y - p.y;
      p.x = t.x;
      p.y = t.y;
      if (!p.moved && Math.hypot(t.x - p.from.x, t.y - p.from.y) > (p.kind === 'mouse' ? 3 : 8)) {
        p.moved = true;
        scheduleOnRN(slid);
      }
      if (p.mode === 'pan' && p.moved) slide(p, dx, dy);
      else if (p.mode === 'ask' || p.mode === 'tool') scheduleOnRN(move, touch(p));
    };
    const roll = (p: Press) => {
      'worklet';
      if (p.moved && p.kind !== 'mouse' && Date.now() - p.at < 60) fling({ tx, ty, scale, stage }, p.vx, p.vy);
    };
    const lift = (p: Press, t: Spot) => {
      'worklet';
      p.x = t.x;
      p.y = t.y;
      const { mode } = p;
      p.mode = 'over';
      if (mode === 'ink') {
        const at = onPage(t.x, t.y);
        end(at.x, at.y);
      } else if (mode === 'ask' || mode === 'tool' || mode === 'pan') {
        scheduleOnRN(up, touch(p), p.moved);
        if (mode === 'pan') roll(p);
      }
    };

    return {
      minDistance: 0,
      // Two fingers on the trackpad of an iPad scroll without touching anything.
      enableTrackpadTwoFingerGesture: true,
      onTouchesDown: (e) => {
        'worklet';
        const t = e.changedTouches[0];
        if (!t) return;
        const p = press.value;
        if (!p || p.mode === 'over' || e.numberOfTouches < 2) {
          cancelAnimation(tx);
          cancelAnimation(ty);
          cancelAnimation(scale);
          const next = land(t);
          // A second finger comes without an announcement of its own.
          if (landed.value) begin(next, e.numberOfTouches < 2 ? landed.value.kind : e.pointerType === PointerType.STYLUS ? 'pen' : 'touch', landed.value.pressure);
          return;
        }
        if (e.pointerType === PointerType.STYLUS && p.kind === 'touch') {
          // The hand was there first, but the pen is what counts.
          drop(p);
          begin(land(t), 'pen', 0.5);
          return;
        }
        if (p.kind !== 'touch' || p.mode === 'pinch') return;
        const [a, b] = e.allTouches;
        if (!a || !b) return;
        drop(p);
        p.moved = true;
        pinch(p, a, b);
      },
      onBegin: (e) => {
        'worklet';
        const kind = e.pointerType === PointerType.STYLUS ? 'pen' : e.pointerType === PointerType.MOUSE ? 'mouse' : 'touch';
        const pressure = e.stylusData?.pressure ?? -1;
        landed.value = { kind, pressure: pressure < 0 ? 0.5 : pressure };
        const p = press.value;
        if (p?.mode === 'new') begin(p, kind, landed.value.pressure);
      },
      onTouchesMove: (e) => {
        'worklet';
        const p = press.value;
        if (!p) return;
        if (p.mode === 'pinch') {
          const [a, b] = e.allTouches;
          if (a && b) pinch(p, a, b);
          return;
        }
        for (const t of e.changedTouches) {
          if (t.id !== p.finger) continue;
          if (p.mode === 'ink') {
            const at = onPage(t.x, t.y);
            add(at.x, at.y, landed.value?.pressure ?? 0.5, 0.9 / Math.max(0.5, scale.value));
          } else follow(p, t);
        }
      },
      onUpdate: (e) => {
        'worklet';
        const p = press.value;
        if (!p) {
          shift(e.changeX, e.changeY);
          return;
        }
        const pressure = e.stylusData?.pressure ?? -1;
        if (p.mode !== 'ink' || p.kind !== 'pen' || pressure < 0) return;
        if (landed.value) landed.value.pressure = pressure;
        harder(pressure);
      },
      onTouchesUp: (e) => {
        'worklet';
        const p = press.value;
        if (!p) return;
        if (p.mode !== 'pinch') {
          for (const t of e.changedTouches) if (t.id === p.finger) lift(p, t);
          return;
        }
        const rest = e.allTouches.filter((t) => !e.changedTouches.some((gone) => gone.id === t.id));
        const [a, b] = rest;
        if (a && b) {
          // Measured anew, or the paper would jump to the other pair of fingers.
          p.mode = 'over';
          pinch(p, a, b);
        } else if (a) {
          // The finger that stays goes on moving the paper.
          p.mode = 'pan';
          p.finger = a.id;
          p.x = a.x;
          p.y = a.y;
        } else {
          p.mode = 'over';
          roll(p);
        }
      },
      onTouchesCancel: () => {
        'worklet';
        const p = press.value;
        if (!p) return;
        drop(p);
        p.mode = 'over';
      },
      onFinalize: () => {
        'worklet';
        const p = press.value;
        if (p) drop(p);
        press.value = null;
        landed.value = null;
      },
    };
  }, [camera, ink, say, brush, press, landed, count]);

  return usePanGesture(config);
}
