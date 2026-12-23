import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { FontName, Weight } from '@frog/core';
import fontkit from '@pdf-lib/fontkit';

const require = createRequire(import.meta.url);
/** The production build copies the fonts next to the bundle, so it runs without node_modules. */
const beside = path.join(import.meta.dirname, 'fonts');

function find(pkg: string, file: string): string {
  const copied = path.join(beside, path.basename(file));
  if (fs.existsSync(copied)) return copied;
  return path.join(path.dirname(require.resolve(`${pkg}/package.json`)), file);
}

const emojiDir = fs.existsSync(path.join(beside, 'emoji')) ? path.join(beside, 'emoji') : find('@discordapp/twemoji', 'dist/svg');

/** An SVG picture of one emoji, or null when there is none. */
export function emojiSvg(emoji: string): Buffer | null {
  const codes = [...emoji].map((ch) => ch.codePointAt(0)!.toString(16));
  const plain = codes.filter((c) => c !== 'fe0f');
  for (const name of [codes.join('-'), plain.join('-'), plain[0]]) {
    const file = path.join(emojiDir, `${name}.svg`);
    if (fs.existsSync(file)) return fs.readFileSync(file);
  }
  return null;
}

export type FontFile = 'hand400' | 'hand700' | 'sans400' | 'sans700' | 'serif700' | 'fallback400' | 'fallback700';

export const fontFiles: Record<FontFile, string> = {
  hand400: find('@expo-google-fonts/caveat', '400Regular/Caveat_400Regular.ttf'),
  hand700: find('@expo-google-fonts/caveat', '700Bold/Caveat_700Bold.ttf'),
  sans400: find('@expo-google-fonts/dm-sans', '400Regular/DMSans_400Regular.ttf'),
  sans700: find('@expo-google-fonts/dm-sans', '700Bold/DMSans_700Bold.ttf'),
  serif700: find('@expo-google-fonts/fraunces', '700Bold/Fraunces_700Bold.ttf'),
  // Greek, Cyrillic, ticks and maths signs that the three design fonts do not have.
  fallback400: find('dejavu-fonts-ttf', 'ttf/DejaVuSans.ttf'),
  fallback700: find('dejavu-fonts-ttf', 'ttf/DejaVuSans-Bold.ttf'),
};

export function fontFor(font: FontName, weight: Weight): FontFile {
  return font === 'serif' ? 'serif700' : `${font}${weight}`;
}

interface Face {
  unitsPerEm: number;
  hasGlyphForCodePoint(codePoint: number): boolean;
  glyphForCodePoint(codePoint: number): { id: number; advanceWidth: number };
}
const faces = new Map<FontFile, Face>();

function face(file: FontFile): Face {
  let f = faces.get(file);
  if (!f) {
    f = (fontkit as unknown as { create(data: Uint8Array): Face }).create(fs.readFileSync(fontFiles[file]));
    faces.set(file, f);
  }
  return f;
}

/** Spaces, joiners and direction marks. A font does not need to have them. */
export const INVISIBLE = /[\s\p{Cc}\p{Cf}]/u;

export function hasGlyphs(file: FontFile, text: string): boolean {
  const f = face(file);
  return [...text].every((ch) => INVISIBLE.test(ch) || f.hasGlyphForCodePoint(ch.codePointAt(0)!));
}

/** The plain glyph for each character, and how wide they are together at `size`. */
export function glyphs(file: FontFile, text: string, size: number): { ids: number[]; width: number } {
  const f = face(file);
  const found = [...text].map((ch) => f.glyphForCodePoint(ch.codePointAt(0)!));
  return { ids: found.map((g) => g.id), width: (found.reduce((sum, g) => sum + g.advanceWidth, 0) * size) / f.unitsPerEm };
}
