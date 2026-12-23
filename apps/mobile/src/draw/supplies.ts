import type { Id } from '@frog/core';
import NetInfo from '@react-native-community/netinfo';
import { Skia, type SkImage, type SkTypefaceFontProvider } from '@shopify/react-native-skia';
import { Asset } from 'expo-asset';
import { useMemo, useSyncExternalStore } from 'react';
import { fetchFile } from '@/data/files';
import { FONTS } from '@/lib/fonts';
import type { ImageSource } from './Prims';
import type { Supplies } from './skia';

/** How many pictures stay in memory, besides those on the page that is open. */
const KEEP = 40;
/** Pictures that did not arrive are asked for again after this long, or as soon as there is a connection. */
const RETRY = 30_000;

let fonts: SkTypefaceFontProvider | null = null;
let version = 0;
const images = new Map<Id, SkImage | null>();
const failed = new Set<Id>();
/** Asked for since the last change, so they are on the screen. */
const shown = { version: 0, ids: new Set<Id>() };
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

let retry: ReturnType<typeof setTimeout> | null = null;
function askAgain(): void {
  if (retry) clearTimeout(retry);
  retry = null;
  if (!failed.size) return;
  for (const id of failed) images.delete(id);
  failed.clear();
  changed();
}
NetInfo.addEventListener(({ isConnected }) => {
  if (isConnected) askAgain();
});

function imageAt(id: Id, uri: string): SkImage | null {
  if (shown.version !== version) {
    shown.version = version;
    shown.ids.clear();
  }
  shown.ids.add(id);
  const known = images.get(id);
  if (known !== undefined) {
    // The ones used last are the last to go.
    images.delete(id);
    images.set(id, known);
    return known;
  }
  images.set(id, null);
  void fetchFile(id, uri)
    .catch(() => uri)
    .then((here) => Skia.Data.fromURI(here))
    .then((data) => Skia.Image.MakeImageFromEncoded(data))
    .catch(() => null)
    .then((image) => {
      if (image) {
        images.set(id, image);
        for (const old of images.keys()) {
          if (images.size <= KEEP) break;
          if (!shown.ids.has(old)) images.delete(old);
        }
        changed();
      } else {
        failed.add(id);
        retry ??= setTimeout(askAgain, RETRY);
      }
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
        return uri ? imageAt(id, uri) : null;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, now],
  );
}
