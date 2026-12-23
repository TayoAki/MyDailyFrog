import type { Box, Point } from '@frog/core';
import { cancelAnimation, Easing, makeMutable, withDecay, withTiming } from 'react-native-reanimated';
import { clampView, fitView, MAX_SCALE, revealView, zoomView, type Stage, type View } from './view';

/** Lets the paper roll on after a flick. */
export function fling({ tx, ty, scale, stage }: Pick<Camera, 'tx' | 'ty' | 'scale' | 'stage'>, vx: number, vy: number): void {
  'worklet';
  const low = clampView({ tx: -1e6, ty: -1e6, scale: scale.value }, stage.value);
  const high = clampView({ tx: 1e6, ty: 1e6, scale: scale.value }, stage.value);
  if (Math.abs(vx) > 40 && tx.value > low.tx && tx.value < high.tx) tx.value = withDecay({ velocity: vx, clamp: [low.tx, high.tx] });
  if (Math.abs(vy) > 40 && ty.value > low.ty && ty.value < high.ty) ty.value = withDecay({ velocity: vy, clamp: [low.ty, high.ty] });
}

/** Where the paper is on screen. The values live on the UI thread, so moving it never waits for React. */
export class Camera {
  readonly tx = makeMutable(0);
  readonly ty = makeMutable(0);
  readonly scale = makeMutable(1);
  /** For worklets. This thread uses `room`: on phones, what it writes here cannot be read back until a moment later. */
  readonly stage = makeMutable<Stage>({ w: 1, h: 1, top: 0, bottom: 0 });
  /** The part of the screen that the paper has to itself. */
  room: Stage = { w: 1, h: 1, top: 0, bottom: 0 };
  /** The furthest one can zoom out. */
  readonly least = makeMutable(0.2);
  /** Where the page is first shown, to go back to. */
  home: View = { tx: 0, ty: 0, scale: 1 };
  /** The zoom at the latest press. On phones, reading the live value makes this thread wait for the other one. */
  zoom = 1;

  get view(): View {
    return { tx: this.tx.value, ty: this.ty.value, scale: this.scale.value };
  }

  setRoom(room: Stage): void {
    this.room = room;
    this.stage.value = room;
  }

  stop(): void {
    cancelAnimation(this.tx);
    cancelAnimation(this.ty);
    cancelAnimation(this.scale);
  }

  jump(v: View): void {
    this.tx.value = v.tx;
    this.ty.value = v.ty;
    this.scale.value = v.scale;
  }

  glide(v: View, duration = 220): void {
    const how = { duration, easing: Easing.out(Easing.cubic) };
    this.tx.value = withTiming(v.tx, how);
    this.ty.value = withTiming(v.ty, how);
    this.scale.value = withTiming(v.scale, how);
  }

  pan(dx: number, dy: number): void {
    const v = this.view;
    this.jump(clampView({ tx: v.tx + dx, ty: v.ty + dy, scale: v.scale }, this.room));
  }

  fling(vx: number, vy: number): void {
    fling(this, vx, vy);
  }

  zoomAt(factor: number, x: number, y: number): void {
    const v = this.view;
    this.jump(zoomView(v, v.scale * factor, x, y, this.room, this.least.value));
  }

  /** Zooms in or out by one step, around the middle. */
  zoomStep(by: 1 | -1): void {
    const { w, h } = this.room;
    const v = this.view;
    const steps = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4, MAX_SCALE];
    const next = by > 0 ? steps.find((s) => s > v.scale * 1.02) : steps.findLast((s) => s < v.scale * 0.98);
    if (next) this.glide(zoomView(v, next, w / 2, h / 2, this.room, this.least.value), 160);
  }

  /** Brings something into sight. With `whole` it also zooms out when it is too large to be seen at once. */
  reveal(box: Box, whole = false): void {
    const v = this.view;
    const next = revealView(whole ? fitView(v, box, this.room, this.home.scale) : v, box, this.room);
    if (Math.abs(next.tx - v.tx) > 1 || Math.abs(next.ty - v.ty) > 1 || next.scale !== v.scale) this.glide(next);
  }

  toPage(x: number, y: number): Point {
    const v = this.view;
    this.zoom = v.scale;
    return { x: (x - v.tx) / v.scale, y: (y - v.ty) / v.scale };
  }

  middle(): Point {
    const { w, h, top, bottom } = this.room;
    return this.toPage(w / 2, top + (h - top - bottom) / 2);
  }
}
