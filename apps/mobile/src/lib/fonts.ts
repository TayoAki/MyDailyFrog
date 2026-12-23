import { Caveat_400Regular } from '@expo-google-fonts/caveat/400Regular';
import { Caveat_700Bold } from '@expo-google-fonts/caveat/700Bold';
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { Fraunces_700Bold } from '@expo-google-fonts/fraunces/700Bold';
import type { FontName, Weight } from '@frog/core';

export const FONTS = { Caveat_400Regular, Caveat_700Bold, DMSans_400Regular, DMSans_700Bold, Fraunces_700Bold };

export type Family = keyof typeof FONTS;

/** Every weight is its own family, because phones cannot pick a weight from a loaded font. */
export function family(font: FontName, weight: Weight = 400): Family {
  if (font === 'serif') return 'Fraunces_700Bold';
  if (font === 'hand') return weight === 700 ? 'Caveat_700Bold' : 'Caveat_400Regular';
  return weight === 700 ? 'DMSans_700Bold' : 'DMSans_400Regular';
}
