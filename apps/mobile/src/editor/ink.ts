import { extendStroke, traceLine, traceOutline, type Id, type PageElement } from '@frog/core';
import { Skia, type SkPath, type SkPathBuilder, type SkPicture } from '@shopify/react-native-skia';
import { useCallback, useMemo, useRef } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { drawInk } from '@/draw/skia';
import type { Editor, LiveStroke } from './editor';
import { setTools, useTools } from './tools';

/** Longer strokes go on as a new one, like in the editor. */
const MAX_SAMPLES = 3000;
/** The start of a long stroke is traced once and kept, so drawing does not get slower towards its end. */
const PIECE = 120;
const OVERLAP = 6;

interface Ink extends LiveStroke {
  kept: SkPathBuilder;
  /** How many samples are in `kept`. */
  done: number;
  since: number;
}

function trace(ink: Ink, from: number, to: number, into: SkPathBuilder): void {
  'worklet';
  const part = ink.points.slice(Math.max(0, from - OVERLAP) * ink.stride, to * ink.stride);
  if (ink.stride === 3) traceOutline(part, ink.width, into);
  else traceLine(part, 2, into);
}

function pathOf(ink: Ink): SkPath {
  'worklet';
  const count = ink.points.length / ink.stride;
  while (count - ink.done > PIECE * 2) {
    trace(ink, ink.done, ink.done + PIECE, ink.kept);
    ink.done += PIECE;
  }
  const kept = ink.kept.build();
  const whole = Skia.PathBuilder.MakeFromPath(kept);
  trace(ink, ink.done, count, whole);
  const path = whole.detach();
  whole.dispose();
  kept.dispose();
  return path;
}

interface Finished {
  n: number;
  picture: SkPicture;
}

/** Finished strokes that the page does not show yet, and the one that is being drawn. */
function pictureOf(finished: Finished[], ink: Ink | null): SkPicture {
  'worklet';
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording();
  for (const f of finished) canvas.drawPicture(f.picture);
  if (ink) {
    const path = pathOf(ink);
    drawInk(canvas, path, ink, ink.stride === 3);
    path.dispose();
  }
  const picture = recorder.finishRecordingAsPicture();
  recorder.dispose();
  return picture;
}

/**
 * The stroke under the pen. It lives on the UI thread from the first touch to the last, so it keeps
 * up with the hand however busy the rest of the app is. Only then the editor gets it.
 */
export function useInk(editor: Editor) {
  const live = useSharedValue<Ink | null>(null);
  const finished = useSharedValue<Finished[]>([]);
  const count = useSharedValue(0);
  const blank = useMemo(() => {
    const recorder = Skia.PictureRecorder();
    recorder.beginRecording();
    return recorder.finishRecordingAsPicture();
  }, []);
  const picture = useSharedValue<SkPicture>(blank);
  const waiting = useRef(new Map<Id, number>());

  const drop = useCallback(
    (gone: number[]) => {
      scheduleOnUI(() => {
        'worklet';
        finished.value = finished.value.filter((f) => !gone.includes(f.n));
        picture.value = pictureOf(finished.value, live.value);
      });
    },
    [finished, live, picture],
  );

  const save = useCallback(
    (n: number, stroke: LiveStroke) => {
      // A pen in use means the hand rests on the paper.
      if (stroke.stride === 3 && useTools.getState().finger) setTools({ finger: false });
      const id = editor.saveStroke(stroke);
      if (id) waiting.current.set(id, n);
      else drop([n]);
    },
    [editor, drop],
  );

  /** Takes finished strokes away once the page itself shows them, or has already lost them again. */
  const shown = useCallback(
    (elements: PageElement[]) => {
      if (!waiting.current.size) return;
      const there = new Set(elements.map((el) => el.id));
      const kept = new Set(editor.elements.map((el) => el.id));
      const gone = [...waiting.current].filter(([id]) => there.has(id) || !kept.has(id));
      if (!gone.length) return;
      for (const [id] of gone) waiting.current.delete(id);
      drop(gone.map(([, n]) => n));
    },
    [editor, drop],
  );

  return useMemo(() => {
    const redraw = () => {
      'worklet';
      picture.value = pictureOf(finished.value, live.value);
    };
    const start = (tool: LiveStroke['tool'], color: string, width: number, stride: 2 | 3, x: number, y: number, pressure: number) => {
      'worklet';
      live.value = { tool, color, width, stride, points: stride === 3 ? [x, y, pressure] : [x, y], kept: Skia.PathBuilder.Make(), done: 0, since: Date.now() };
      redraw();
    };
    const finish = () => {
      'worklet';
      const ink = live.value;
      if (!ink) return;
      live.value = null;
      count.value += 1;
      finished.value = [...finished.value, { n: count.value, picture: pictureOf([], ink) }];
      ink.kept.dispose();
      redraw();
      const { tool, color, width, stride, points } = ink;
      scheduleOnRN(save, count.value, { tool, color, width, stride, points });
    };
    const add = (x: number, y: number, pressure: number, least: number) => {
      'worklet';
      const ink = live.value;
      if (!ink || !extendStroke(ink.points, ink.stride, x, y, pressure, least)) return;
      if (ink.points.length / ink.stride < MAX_SAMPLES) {
        redraw();
        return;
      }
      finish();
      start(ink.tool, ink.color, ink.width, ink.stride, x, y, pressure);
    };
    /** Pressure arrives right after the position it belongs to. */
    const harder = (pressure: number) => {
      'worklet';
      const ink = live.value;
      if (!ink || ink.stride !== 3) return;
      ink.points[ink.points.length - 1] = pressure;
      redraw();
    };
    /** Smoothing lags a little behind. The end has to be where the pen was lifted. */
    const end = (x: number, y: number) => {
      'worklet';
      const ink = live.value;
      if (ink && ink.points.length > ink.stride) {
        if (ink.stride === 3) ink.points.push(x, y, ink.points[ink.points.length - 1]!);
        else ink.points.push(x, y);
      }
      finish();
    };
    /** Something else took over. Keeps a stroke that was clearly meant. */
    const stop = () => {
      'worklet';
      const ink = live.value;
      if (!ink) return;
      if (Date.now() - ink.since > 400) {
        finish();
        return;
      }
      live.value = null;
      ink.kept.dispose();
      redraw();
    };
    return { picture, start, add, harder, end, stop, shown };
  }, [live, finished, count, picture, save, shown]);
}
