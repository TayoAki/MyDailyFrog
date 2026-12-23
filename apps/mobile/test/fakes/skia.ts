/** Skia itself, built for Node, in the place of the one inside the app. */
import { getSkiaExports } from '@shopify/react-native-skia/lib/module/headless/index.js';
import CanvasKitInit from 'canvaskit-wasm/bin/full/canvaskit';

type Api = (typeof import('@shopify/react-native-skia'))['Skia'];

export { BlendMode, FilterMode, MipmapMode, PaintStyle, PointMode, StrokeCap, StrokeJoin } from '@shopify/react-native-skia/lib/module/skia/types';

export let Skia: Api;

/** Has to be waited for before anything is drawn. */
export async function startSkia(): Promise<Api> {
  (globalThis as { CanvasKit?: unknown }).CanvasKit = await CanvasKitInit();
  Skia = getSkiaExports().Skia as unknown as Api;
  return Skia;
}
