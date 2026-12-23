import { useState } from 'react';
import { withNotebook, type ShelfItem } from '@/data/library';
import { Cover } from '@/draw/Cover';
import { imagesAt } from '@/draw/images';
import { useLayout } from '@/lib/layout';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { openDialog } from '@/ui/overlay';
import { View } from 'react-native';
import { CoverPicker, type CoverChoice } from './CoverPicker';

function ChooseCover({ item, close }: { item: ShelfItem; close: () => void }) {
  const { compact, width } = useLayout();
  const [choice, setChoice] = useState<CoverChoice>({ cover: item.cover });
  const save = () => {
    close();
    void withNotebook(item.id, (n) => {
      if (choice.upload) void n.addFile(choice.upload.id, choice.upload.picture.data, choice.upload.picture.type);
      n.setDetails({ cover: choice.cover });
    });
  };
  return (
    <Dialog
      title="Change cover"
      onClose={close}
      footer={
        <>
          <Button label="Cancel" onPress={close} />
          <Button kind="primary" label="Use this cover" onPress={save} />
        </>
      }>
      <View style={{ alignItems: 'center', marginBottom: 22 }}>
        <Cover cover={choice.cover} title={item.title} width={150} image={imagesAt(item.place)} />
      </View>
      <CoverPicker title={item.title} value={choice} onChange={setChoice} width={compact ? Math.min(width, 616) - 44 : 534} image={imagesAt(item.place)} />
    </Dialog>
  );
}

export function chooseCover(item: ShelfItem): void {
  openDialog((close) => <ChooseCover item={item} close={close} />);
}
