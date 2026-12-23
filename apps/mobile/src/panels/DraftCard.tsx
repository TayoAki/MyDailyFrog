import { colors, layoutDraft, pageHeading, plain, seedBounds, seedElements, type Draft } from '@frog/core';
import { memo, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Prims, type ImageSource } from '@/draw/Prims';
import { primsOf } from '@/draw/primsOf';
import { useLayout } from '@/lib/layout';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { openDialog } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { Svg } from '@/ui/tags';
import { T } from '@/ui/Text';

/** Drafts bring no pictures. */
const NO_IMAGE: ImageSource = () => null;
const EDGE = 28;
const COLUMN = { x: EDGE, w: 694, top: EDGE };
const WIDTH = COLUMN.w + EDGE * 2;

/** What a draft will look like on the page, one drawing per sheet. */
function useSheets(draft: Draft) {
  return useMemo(() => {
    let n = 0;
    const id = () => `d${n++}`;
    const heading = draft.placement === 'new_page' ? pageHeading(draft.title, COLUMN) : [];
    const under = seedBounds(heading);
    const sheets = layoutDraft(draft.blocks, COLUMN, under ? under.y + under.h + 30 : COLUMN.top, id);
    return sheets.map((seeds, i) => {
      const all = i ? seeds : [...heading, ...seeds];
      const box = seedBounds(all);
      return { prims: seedElements(all, 'draft', 1, 0, id).flatMap(primsOf), height: box ? box.y + box.h + EDGE : 0 };
    });
  }, [draft]);
}

const Sheets = memo(function Sheets({ draft, width }: { draft: Draft; width: number }) {
  const sheets = useSheets(draft);
  return (
    <View style={{ width }}>
      {sheets.map((s, i) => (
        <View key={i} style={{ height: (s.height * width) / WIDTH, borderTopWidth: i ? 1 : 0, borderColor: '#e0e7de' }}>
          <Svg width={width} height={(s.height * width) / WIDTH} viewBox={`0 0 ${WIDTH} ${s.height}`}>
            <Prims prims={s.prims} image={NO_IMAGE} />
          </Svg>
        </View>
      ))}
    </View>
  );
});

interface Add {
  label: string;
  run: () => void;
}

function Larger({ draft, add, onClose }: { draft: Draft; add: Add | null; onClose: () => void }) {
  const { width } = useLayout();
  const room = Math.min(WIDTH, width - 44);
  return (
    <Dialog
      title="Preview"
      width={room + 82}
      onClose={onClose}
      footer={
        add ? (
          <>
            <Button label="Close" onPress={onClose} />
            <Button
              kind="primary"
              label={add.label}
              onPress={() => {
                onClose();
                add.run();
              }}
            />
          </>
        ) : null
      }>
      <View style={{ borderWidth: 1, borderColor: '#e0e7de', borderRadius: 14, overflow: 'hidden' }}>
        <ScrollView horizontal scrollEnabled={false}>
          <Sheets draft={draft} width={room - 2} />
        </ScrollView>
      </View>
    </Dialog>
  );
}

const MOST = 300;

/** Shows what Pip offers. One line of writing is shown as it is, anything else as it will look on paper. */
export function DraftCard({ draft, width, add }: { draft: Draft; width: number; add: Add | null }) {
  const [height, setHeight] = useState(0);
  const [only] = draft.blocks;
  const line = draft.blocks.length === 1 && draft.placement === 'this_page' && (only!.type === 'question' || only!.type === 'text' || only!.type === 'sticky') ? plain(only!.text) : null;
  if (line !== null) {
    return (
      <View style={{ backgroundColor: colors.cream, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 9, minHeight: 76 }}>
        <T size={17} line={29} selectable>
          {line}
        </T>
      </View>
    );
  }
  return (
    <Press
      tip={`Preview ${draft.title}`}
      onPress={() => openDialog((close) => <Larger draft={draft} add={add} onClose={close} />)}
      hover={{ borderColor: '#a9bdb0' }}
      style={{ borderWidth: 1, borderColor: '#d8e1d5', borderRadius: 14, backgroundColor: colors.white, maxHeight: MOST, overflow: 'hidden' }}>
      <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        <Sheets draft={draft} width={width - 2} />
      </View>
      {height > MOST ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: MOST - 72, height: 70, backgroundImage: 'linear-gradient(to bottom, rgba(255, 255, 255, 0), rgba(255, 255, 255, 0.94))' }} /> : null}
      <View style={{ position: 'absolute', right: 8, top: 8, width: 30, height: 30, borderRadius: 9, backgroundColor: 'rgba(255, 255, 255, 0.92)', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="fit" size={17} color={colors.muted} />
      </View>
    </Press>
  );
}
