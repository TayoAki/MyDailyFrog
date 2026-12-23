import type { Id } from '@frog/core';
import { Skia, type SkImage, type SkTypefaceFontProvider } from '@shopify/react-native-skia';
import { Asset } from 'expo-asset';
import { useMemo, useSyncExternalStore } from 'react';
import { FONTS } from '@/lib/fonts';
import type { ImageSource } from './Prims';
import type { Supplies } from './skia';

/** How many pictures stay in memory. */
const KEEP = 40;

let fonts: SkTypefaceFontProvider | null = null;
let version = 0;
const images = new Map<string, SkImage | null>();
const watchers = new Set<() => void>();

function changed(): void {
  version++;
  for (const run of watchers) run();
}

let loading: Promise<void> | null = null;
/** Skia has its own list of fonts, apart from the one the rest of the app uses. */
function loadFonts(): Promise<void> {
  return (loading ??= (async () => {
    const provider = Skia.TypefaceFontProvider.Make();
    for (const [name, source] of Object.entries(FONTS)) {
      const asset = await Asset.fromModule(source).downloadAsync();
      const face = Skia.Typeface.MakeFreeTypeFaceFromData(await Skia.Data.fromURI(asset.localUri ?? asset.uri));
      if (face) provider.registerFont(face, name);
    }
    fonts = provider;
    changed();
  })().catch((error) => {
    loading = null;
    console.warn('The fonts for pages did not load', error);
  }));
}

function imageAt(uri: string): SkImage | null {
  const known = images.get(uri);
  if (known !== undefined) {
    // The ones used last are the last to go.
    images.delete(uri);
    images.set(uri, known);
    return known;
  }
  images.set(uri, null);
  void Skia.Data.fromURI(uri)
    .then((data) => Skia.Image.MakeImageFromEncoded(data))
    .catch(() => null)
    .then((image) => {
      if (image) {
        images.set(uri, image);
        for (const old of images.keys()) {
          if (images.size <= KEEP) break;
          images.delete(old);
        }
        changed();
      } else setTimeout(() => images.delete(uri), 5000);
    });
  return null;
}

function watch(run: () => void): () => void {
  watchers.add(run);
  void loadFonts();
  return () => watchers.delete(run);
}

/** A new object each time more has arrived, so whatever was drawn without it is drawn again. */
export function useSupplies(source: ImageSource): Supplies {
  const now = useSyncExternalStore(watch, () => version);
  return useMemo(
    () => ({
      fonts,
      image: (id: Id) => {
        const uri = source(id);
        return uri ? imageAt(uri) : null;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, now],
  );
}
