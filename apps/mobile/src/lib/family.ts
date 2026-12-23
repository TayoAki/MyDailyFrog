import type { FontName, Weight } from '@frog/core';

export type Family = 'Caveat_400Regular' | 'Caveat_700Bold' | 'DMSans_400Regular' | 'DMSans_700Bold' | 'Fraunces_700Bold';

/** Every weight is its own family, because phones cannot pick a weight from a loaded font. */
export function family(font: FontName, weight: Weight = 400): Family {
  if (font === 'serif') return 'Fraunces_700Bold';
  if (font === 'hand') return weight === 700 ? 'Caveat_700Bold' : 'Caveat_400Regular';
  return weight === 700 ? 'DMSans_700Bold' : 'DMSans_400Regular';
}
