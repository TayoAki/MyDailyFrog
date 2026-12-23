import { colors, pageName, type ExportFormat, type Id, type NotebookSummary } from '@frog/core';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ApiError, exportPath, type Remote } from '@/data/api';
import { placeOf } from '@/data/library';
import { remote as remoteAt } from '@/data/session';
import { useBook, useNotebook } from '@/data/useNotebook';
import { saveExport } from '@/lib/download';
import { useLayout } from '@/lib/layout';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Check, Label, Problem, Select } from '@/ui/Field';
import { openMenu } from '@/ui/Menu';
import { openDialog, openPopover, toast } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';

const FORMATS: { id: ExportFormat; label: string; detail: string }[] = [
  { id: 'pdf', label: 'PDF', detail: 'One document' },
  { id: 'png', label: 'PNG', detail: 'One page' },
  { id: 'zip', label: 'ZIP', detail: 'Individual PNG files' },
];

function PagePicker({ names, picked, onChange }: { names: { id: Id; name: string }[]; picked: Set<Id> | null; onChange: (picked: Set<Id> | null) => void }) {
  const [on, setOn] = useState(picked);
  const change = (next: Set<Id> | null) => {
    setOn(next);
    onChange(next);
  };
  return (
    <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ padding: 14, gap: 4 }}>
      <Check label={`All ${names.length} pages`} value={on === null} onChange={() => change(null)} />
      <View style={{ height: 1, backgroundColor: '#e3e9e1', marginVertical: 6 }} />
      {names.map(({ id, name }, i) => (
        <Check
          key={id}
          label={`${i + 1}. ${name}`}
          value={on === null || on.has(id)}
          onChange={(value) => {
            const next = new Set(on ?? names.map((n) => n.id));
            if (value) next.add(id);
            else next.delete(id);
            change(next.size === names.length ? null : next);
          }}
        />
      ))}
    </ScrollView>
  );
}

function Export({ summary, pageId, from, close }: { summary: NotebookSummary; pageId?: Id | null; from?: Remote; close: () => void }) {
  const { compact } = useLayout();
  const notebook = useNotebook(summary.id, from);
  const pages = useBook(notebook, (s) => s.pages);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [picked, setPicked] = useState<Set<Id> | null>(null);
  const [single, setSingle] = useState<Id | null>(pageId ?? null);
  const [paper, setPaper] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const names = useMemo(() => pages.map((p, i) => ({ id: p.id, name: pageName(p, i) })), [pages]);
  const one = names.findIndex((n) => n.id === single);
  const current = names[one === -1 ? 0 : one];
  const count = picked ? picked.size : names.length;

  const number = `Page ${Math.max(one, 0) + 1}`;
  // A page without a name of its own is called by its number.
  const label = format === 'png' ? (!current ? 'One page' : current.name === number ? number : `${number} · ${current.name}`) : picked ? (count === 1 ? `1 page · ${names.find((n) => picked.has(n.id))?.name}` : `${count} of ${names.length} pages`) : names.length === 1 ? 'The only page' : `All ${names.length || summary.pageCount} pages`;

  const run = async () => {
    setBusy(true);
    setProblem('');
    try {
      // The server draws the file, so it has to know the latest edits.
      if (notebook.unsent) await notebook.sync();
      if (notebook.unsent) throw new ApiError('Your last changes have not been saved online yet. Try again when you are connected.', 0, 'offline');
      const ids = format === 'png' ? (current?.id ?? '') : picked ? names.filter((n) => picked.has(n.id)).map((n) => n.id).join(',') : 'all';
      const saved = await saveExport(from ?? remoteAt(placeOf(summary.id)), exportPath(summary.id, { format, pages: ids, paper }), `${summary.title}.${format}`);
      close();
      if (saved) toast(`${saved} is ready.`);
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Export notebook"
      onClose={close}
      footer={
        <>
          <Button label="Cancel" onPress={close} />
          <Button kind="primary" label={`Export ${format.toUpperCase()}`} busy={busy} disabled={!count || !names.length} onPress={run} style={{ minWidth: 192 }} />
        </>
      }>
      <Label>Format</Label>
      <View role="radiogroup" aria-label="Format" style={{ gap: 16 }}>
        {FORMATS.map((f) => (
          <Press
            key={f.id}
            role="radio"
            aria-checked={format === f.id}
            aria-label={`${f.label}, ${f.detail}`}
            onPress={() => setFormat(f.id)}
            hover={{ backgroundColor: '#f7faf5' }}
            style={{ height: 48, borderWidth: format === f.id ? 2 : 1, borderColor: format === f.id ? colors.primary : colors.border, borderRadius: 13, paddingHorizontal: format === f.id ? 16 : 17, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>{format === f.id ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.ink }} /> : null}</View>
            <T bold selectable={false}>
              {f.label}
              <T selectable={false}> · {f.detail}</T>
            </T>
          </Press>
        ))}
      </View>
      <Label style={{ marginTop: 26 }}>{format === 'png' ? 'Page' : 'Pages'}</Label>
      <Select
        name="Pages"
        value={label}
        onOpen={(anchor) => {
          if (format === 'png') openMenu(anchor, names.map((n, i) => ({ label: `${i + 1}. ${n.name}`, checked: n.id === current?.id, run: () => setSingle(n.id) })), { width: compact ? 300 : 420 });
          else openPopover(anchor, () => <PagePicker names={names} picked={picked} onChange={setPicked} />, { name: 'Pages', width: compact ? 300 : 420 });
        }}
      />
      <View style={{ height: 24 }} />
      <Check label="Include paper background" value={paper} onChange={setPaper} />
      <Problem>{problem}</Problem>
    </Dialog>
  );
}

export function exportNotebook(summary: NotebookSummary, options: { pageId?: Id | null; from?: Remote } = {}): void {
  openDialog((close) => <Export summary={summary} {...options} close={close} />);
}
