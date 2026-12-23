import { colors, COVER_H, COVER_W, COVERS, defaultCover, newId, type Cover as CoverData } from '@frog/core';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { keepFile, localUri } from '@/data/files';
import { Cover } from '@/draw/Cover';
import type { ImageSource } from '@/draw/Prims';
import { pickPicture, type Picture } from '@/lib/pictures';
import { LinkButton } from '@/ui/Button';
import { complain } from '@/ui/overlay';
import { Press } from '@/ui/Press';

export interface CoverChoice {
  cover: CoverData;
  /** Set when the person picked a picture that still has to be sent. */
  upload?: { id: string; picture: Picture };
}

export function CoverPicker({ title, value, onChange, width, image = localUri }: { title: string; value: CoverChoice; onChange: (choice: CoverChoice) => void; width: number; image?: ImageSource }) {
  const [custom, setCustom] = useState<CoverChoice | null>(value.cover.image ? value : null);
  const [busy, setBusy] = useState(false);
  const cover = Math.min(91, Math.floor((width - 16 * 4) / 5));
  // Five fit in the row, so a picture at the end would be out of sight.
  const choices: CoverChoice[] = [...(custom ? [custom] : []), ...COVERS.map((_, i) => ({ cover: defaultCover(i) }))];
  const same = (c: CoverChoice) => (value.cover.image ? c.cover.image === value.cover.image : !c.cover.image && c.cover.art === value.cover.art);

  const upload = async () => {
    setBusy(true);
    try {
      const picture = await pickPicture({ max: 900, crop: COVER_W / COVER_H });
      if (!picture) return;
      const id = newId();
      await keepFile(id, picture.data);
      const choice: CoverChoice = { cover: { ...defaultCover(0), image: id }, upload: { id, picture } };
      setCustom(choice);
      onChange(choice);
    } catch (error) {
      complain(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} role="radiogroup" aria-label="Cover" style={{ marginHorizontal: -5 }} contentContainerStyle={{ gap: Math.max(6, (width - cover * 5) / 4 - 10), paddingVertical: 5 }}>
        {choices.map((c) => (
          <Press
            key={c.cover.image ?? c.cover.art}
            role="radio"
            aria-checked={same(c)}
            aria-label={c.cover.image ? 'Your picture' : `${c.cover.art} cover`}
            onPress={() => onChange(c)}
            style={{ padding: 3, borderRadius: 11, borderWidth: 2, borderColor: same(c) ? colors.primary : 'transparent' }}>
            <Cover cover={c.cover} title={title} width={cover} image={image} />
          </Press>
        ))}
      </ScrollView>
      <LinkButton label={busy ? 'Opening…' : 'Upload a custom cover'} icon="plus" size={16} disabled={busy} onPress={upload} style={{ marginTop: 10 }} />
    </View>
  );
}
