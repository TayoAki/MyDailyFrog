import { colors, defaultCover, newId, template as findTemplate } from '@frog/core';
import { useState } from 'react';
import { View } from 'react-native';
import { createNotebook, release, useLibrary } from '@/data/library';
import { useSession } from '@/data/session';
import { useLive } from '@/lib/hooks';
import { useLayout } from '@/lib/layout';
import { openPage } from '@/lib/open';
import { Button, LinkButton } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Input, Label } from '@/ui/Field';
import { openDialog } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { CoverPicker, type CoverChoice } from './CoverPicker';
import { chooseTemplate, TemplateSample } from './Templates';

function NewNotebook({ close }: { close: () => void }) {
  const { compact, width } = useLayout();
  const own = useSession((s) => s.own);
  const count = useLibrary((s) => s.items.length);
  const [title, setTitle, typed] = useLive('');
  const [choice, setChoice] = useState<CoverChoice>(() => ({ cover: defaultCover(count) }));
  const [template, setTemplate] = useState('dots');
  const [busy, setBusy, working] = useLive(false);
  const browse = () => chooseTemplate(template, setTemplate);

  const create = async () => {
    if (working()) return;
    setBusy(true);
    const now = Date.now();
    const page = { id: newId(), title: '', template, order: 1, createdAt: now, updatedAt: now };
    const notebook = await createNotebook({ title: typed().trim() || 'Untitled notebook', cover: choice.cover, content: [{ page, elements: [] }] });
    if (choice.upload) await notebook.addFile(choice.upload.id, choice.upload.picture.data, choice.upload.picture.type);
    close();
    openPage(notebook.id);
    // The editor holds it from here on.
    setTimeout(() => release(notebook.id), 3000);
  };

  return (
    <Dialog
      title="New notebook"
      onClose={close}
      footer={
        <>
          <Button label="Cancel" onPress={close} />
          <Button kind="primary" label="Create notebook" busy={busy} onPress={create} style={{ minWidth: 192 }} />
        </>
      }>
      <Label>Notebook name</Label>
      <Input name="Notebook name" placeholder="Plant biology" value={title} onChangeText={setTitle} autoFocus={!compact} maxLength={120} returnKeyType="done" onSubmitEditing={create} />
      <Label style={{ marginTop: 26, marginBottom: 6 }}>Cover</Label>
      <CoverPicker title={title.trim() || 'Untitled notebook'} value={choice} onChange={setChoice} width={compact ? Math.min(width, 616) - 44 : 534} />
      <Label style={{ marginTop: 26 }}>First page</Label>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Press aria-label={`First page: ${findTemplate(template).name}`} onPress={browse} hover={{ backgroundColor: '#f7faf5' }} style={{ flex: 1, height: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 8 }}>
          <View style={{ width: 52, height: 32, borderRadius: 6, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.white }}>
            <TemplateSample id={template} width={50} height={30} />
          </View>
          <T numberOfLines={1} selectable={false}>
            {findTemplate(template).name}
          </T>
        </Press>
        <LinkButton label={compact ? 'Browse' : 'Browse templates'} after="external" onPress={browse} style={{ alignSelf: 'center' }} />
      </View>
      {own ? (
        <T size={15} line={21} color={colors.muted} style={{ marginTop: 16 }}>
          It will be kept on your own server, {own.base.replace(/^https?:\/\//, '')}.
        </T>
      ) : null}
    </Dialog>
  );
}

export function newNotebook(): void {
  openDialog((close) => <NewNotebook close={close} />);
}
