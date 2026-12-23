import { clock, colors, LANGUAGES, pageName, whenLabel, type Id, type VoiceLine } from '@frog/core';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { useStore } from 'zustand';
import { chatOf } from '@/data/chat';
import { useSession } from '@/data/session';
import { useBook } from '@/data/useNotebook';
import { allNotes, voiceOf, type Note, type Voice } from '@/data/voice';
import type { Editor } from '@/editor/editor';
import { useNow } from '@/lib/hooks';
import { useLayout } from '@/lib/layout';
import { Button, IconButton, LinkButton, Spinner } from '@/ui/Button';
import { confirm } from '@/ui/Dialog';
import { Problem, Select } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { complain, toast } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { Path, Svg } from '@/ui/tags';
import { T } from '@/ui/Text';
import { PanelTop } from './PanelTop';
import { paragraphs, putOnPage, transcript } from './putOnPage';

export function VoiceNotes({ editor }: { editor: Editor }) {
  const voice = useMemo(() => voiceOf(editor.notebook), [editor]);
  const recording = useStore(voice.store, (s) => s.take !== null);
  const [open, setOpen] = useState<Id | null>(null);
  useEffect(() => void voice.refresh(), [voice]);

  const finish = async () => {
    const id = await voice.finish();
    setOpen(id);
    if (!id) toast('Nothing was said, so there is no note.');
  };
  return (
    <View style={{ flex: 1 }}>
      <PanelTop title="Voice notes" onClose={() => editor.setPanel(null)} />
      {recording ? <Recording voice={voice} editor={editor} onFinish={finish} /> : <Notes voice={voice} editor={editor} open={open} setOpen={setOpen} />}
    </View>
  );
}

function Language({ voice }: { voice: Voice }) {
  const language = useStore(voice.store, (s) => s.language);
  return (
    <Select
      name="Language"
      label
      value={LANGUAGES.find((l) => l.code === language)?.name ?? 'Auto-detect'}
      onOpen={(anchor) => openMenu(anchor, LANGUAGES.map(({ code, name }) => ({ label: name, detail: code === 'auto' ? 'Works best with longer sentences' : undefined, checked: code === language, run: () => voice.setLanguage(code) })))}
    />
  );
}

/** Says what went wrong, and offers what helps. */
function Trouble({ voice }: { voice: Voice }) {
  const trouble = useStore(voice.store, (s) => s.trouble);
  const stuck = useStore(voice.store, (s) => s.stuck);
  if (!trouble && !stuck) return null;
  return (
    <View style={{ gap: 6 }}>
      {trouble ? <Problem>{trouble}</Problem> : null}
      {stuck ? (
        <>
          <Problem>{stuck}</Problem>
          <LinkButton size={15} icon="refresh" label="Try again" onPress={() => voice.again()} />
        </>
      ) : null}
    </View>
  );
}

// While recording

function Recording({ voice, editor, onFinish }: { voice: Voice; editor: Editor; onFinish: () => void }) {
  const mic = useStore(voice.store, (s) => s.mic);
  const seconds = useStore(voice.store, (s) => s.seconds);
  const take = useStore(voice.store, (s) => s.kept.find((k) => k.id === s.take));
  const { compact, width, height } = useLayout();
  const list = useRef<ScrollViewInstance>(null);
  const atEnd = useRef(true);
  const lastY = useRef(0);
  const [room, setRoom] = useState(compact ? width - 40 : 310);
  const on = mic === 'on';
  // Low windows need the space for the words.
  const small = height < 820;

  const follow = () => {
    if (atEnd.current) list.current?.scrollToEnd({ animated: false });
  };
  const side = compact ? 20 : 30;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: side, paddingTop: small ? 8 : 26, gap: small ? 14 : 22 }} onLayout={(e) => setRoom(Math.round(e.nativeEvent.layout.width) - side * 2)}>
        <View role="status" aria-label={on ? 'Recording' : 'Paused'} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 26 }}>
          {on ? <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: colors.record }} /> : <Icon name="pause" size={17} color={colors.muted} />}
          <T bold size={18} color={on ? colors.record : colors.muted} style={{ fontVariant: ['tabular-nums'] }}>
            {`${on ? 'Recording' : mic === 'starting' ? 'Starting' : 'Paused'} ${clock(seconds)}`}
          </T>
        </View>
        <Language voice={voice} />
        <View style={{ marginVertical: small ? 0 : 22 }}>
          <Waveform voice={voice} width={room} height={small ? 60 : 92} on={on} />
        </View>
        <View style={{ flexDirection: 'row', gap: 13, marginTop: small ? 0 : -3 }}>
          <Button icon={on ? 'pause' : 'mic'} label={on ? 'Pause' : 'Go on'} busy={mic === 'starting'} onPress={() => (on ? voice.pause() : void voice.record(take!.pageId))} style={{ flexGrow: 1, flexBasis: 142 }} />
          <Button kind="primary" icon="stop" label="Finish" onPress={onFinish} style={{ flexGrow: 1, flexBasis: 155 }} />
        </View>
        <Trouble voice={voice} />
      </View>
      <T heading={3} bold size={22} line={30} style={{ marginHorizontal: side, marginTop: small ? 18 : 53, marginBottom: 6 }}>
        Live transcript
      </T>
      <ScrollView
        ref={list}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: side, paddingTop: 22, paddingBottom: 26 }}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          if (contentSize.height - contentOffset.y - layoutMeasurement.height < 60) atEnd.current = true;
          else if (contentOffset.y < lastY.current - 2) atEnd.current = false;
          lastY.current = contentOffset.y;
        }}
        scrollEventThrottle={32}
        onContentSizeChange={follow}
        onLayout={follow}>
        <Lines lines={take?.lines ?? []} />
        {take?.parts.length ? (
          <T size={17} line={29} color={colors.muted}>
            Writing it down…
          </T>
        ) : take?.lines.length ? null : (
          <T size={17} line={29} color={colors.muted}>
            {`What is said shows up here a few seconds later.${compact || !editor.notebook.canEdit ? '' : ' You can close this and draw in the meantime.'}`}
          </T>
        )}
      </ScrollView>
    </View>
  );
}

function Lines({ lines }: { lines: VoiceLine[] }) {
  return lines.map((l) => (
    <View key={l.at} style={{ marginBottom: 29 }}>
      <T size={17} line={29} style={{ fontVariant: ['tabular-nums'] }}>
        {clock(l.at)}
      </T>
      <T size={17} line={29} selectable>
        {l.text}
      </T>
    </View>
  ));
}

function Waveform({ voice, width, height, on }: { voice: Voice; width: number; height: number; on: boolean }) {
  const levels = useStore(voice.levels);
  const count = Math.max(1, Math.floor((width + 2) / 6));
  const shown = levels.slice(-count);
  const left = (width - (shown.length * 6 - 2)) / 2;
  // The round ends of a line add its thickness to its length.
  const d = shown
    .map((level, i) => {
      const long = 8 + (height - 12) * level;
      return `M${(left + 2 + i * 6).toFixed(1)} ${((height - long) / 2).toFixed(1)}v${long.toFixed(1)}`;
    })
    .join('');
  return (
    <View aria-hidden pointerEvents="none">
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Path d={d} fill="none" stroke={on ? colors.primary : '#b3c2b7'} strokeWidth={4} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

// Before and after

function Notes({ voice, editor, open, setOpen }: { voice: Voice; editor: Editor; open: Id | null; setOpen: (id: Id | null) => void }) {
  const state = useStore(voice.store);
  const available = useSession((s) => editor.notebook.remote.base !== s.base || (s.config?.voice ?? true));
  const { compact } = useLayout();
  const notes = useMemo(() => allNotes(state), [state]);
  const side = compact ? 20 : 30;
  const start = () => {
    const pageId = editor.page?.id;
    if (!pageId) return;
    setOpen(null);
    void voice.record(pageId);
  };
  if (!available) {
    return (
      <T size={17} line={29} style={{ paddingHorizontal: side, paddingTop: 22 }}>
        Voice notes are not set up on this server yet. Its owner needs to add a key for transcription.
      </T>
    );
  }
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: side, paddingTop: 22, paddingBottom: 30, gap: 22 }}>
      {notes.length ? null : (
        <T size={17} line={29}>
          Record a lecture, or think out loud. Pip writes down what is said, and can turn it into notes.
        </T>
      )}
      <View style={{ gap: 13 }}>
        <Language voice={voice} />
        <Button kind="primary" icon="mic" label="Record" busy={state.mic === 'starting'} onPress={start} />
        <Trouble voice={voice} />
      </View>
      {notes.length ? (
        <View style={{ marginTop: 14 }}>
          <T heading={3} bold size={22} line={30} style={{ marginBottom: 14 }}>
            Your notes
          </T>
          <View style={{ gap: 10, marginHorizontal: -10 }}>
            {notes.map((note) => (
              <NoteCard key={note.id} note={note} open={note.id === open} onToggle={() => setOpen(note.id === open ? null : note.id)} voice={voice} editor={editor} />
            ))}
          </View>
        </View>
      ) : state.notes ? null : state.problem ? (
        <View style={{ gap: 14 }}>
          <T size={17} line={27} color={colors.muted}>
            {state.problem}
          </T>
          <LinkButton icon="refresh" label="Try again" onPress={() => void voice.refresh()} />
        </View>
      ) : (
        <Spinner />
      )}
    </ScrollView>
  );
}

function NoteCard({ note, open, onToggle, voice, editor }: { note: Note; open: boolean; onToggle: () => void; voice: Voice; editor: Editor }) {
  const now = useNow();
  const more = useRef<ViewInstance>(null);
  const { compact } = useLayout();
  const pages = useBook(editor.notebook, (s) => s.pages);
  const at = pages.findIndex((p) => p.id === note.pageId);
  const said = note.lines.map((l) => l.text).join(' ');
  const when = whenLabel(note.createdAt, now);

  /** On a phone the panel covers the page. */
  const showPage = () => {
    if (compact) editor.setPanel(null);
  };
  const add = () => {
    putOnPage(editor, transcript(note));
    showPage();
  };
  const visit = () => {
    editor.go(note.pageId);
    showPage();
  };
  const study = () => {
    const chat = chatOf(editor.notebook);
    const start = said.length > 60 ? `${said.slice(0, 60).replace(/\s+\S*$/, '')}…` : said;
    // Pip reads the voice notes of a page. Without that page, the words have to come along.
    const question = at === -1 ? `Turn this voice note into study notes:\n\n${paragraphs(note).join('\n\n').slice(0, 15_000)}` : `Turn the voice note that starts with “${start}” into study notes.`;
    if (at !== -1) editor.go(note.pageId);
    chat.set({ mode: 'ask', whole: false });
    if (chat.state.pending) chat.set({ text: question });
    else chat.ask(at === -1 ? null : note.pageId, question);
    editor.setPanel('pip');
  };
  const menu = () =>
    openMenu(
      more.current!,
      [
        ...(said ? [{ label: 'Copy text', icon: 'copy' as const, run: () => void Clipboard.setStringAsync(paragraphs(note).join('\n\n')).then(() => toast('Copied.'), complain) }] : []),
        ...(at === -1 ? [] : [{ label: 'Go to its page', icon: 'page' as const, run: visit }]),
        'divider' as const,
        {
          label: 'Delete',
          icon: 'trash' as const,
          danger: true,
          run: () => confirm({ title: 'Delete this voice note?', body: 'Its text is deleted for everybody in this notebook. What you added to a page stays there.', action: 'Delete', danger: true, run: () => voice.remove(note.id) }),
        },
      ],
      { align: 'end' },
    );
  return (
    <View style={{ backgroundColor: colors.cream, borderRadius: 14, paddingHorizontal: 10, paddingBottom: open ? 12 : 9 }}>
      <View style={{ flexDirection: 'row' }}>
        <Press aria-expanded={open} aria-label={`${when}, ${clock(note.seconds)}`} onPress={onToggle} hover={{ opacity: 0.75 }} style={{ flex: 1, paddingTop: 9 }}>
          <T bold line={26} numberOfLines={1} selectable={false}>
            {when}
          </T>
          <T size={15} line={22} color={colors.muted} numberOfLines={1} selectable={false}>
            {clock(note.seconds)}
            {at === -1 ? '' : ` · ${pageName(pages[at]!, at)}`}
          </T>
        </Press>
        <IconButton ref={more} icon="more" tip="Options for this note" size={40} iconSize={20} aria-haspopup="menu" onPress={menu} style={{ marginRight: -4, marginTop: 4 }} />
      </View>
      {open ? (
        <>
          <View style={{ marginTop: 12 }}>
            <Lines lines={note.lines} />
          </View>
          {note.waiting ? (
            <T size={17} line={29} color={colors.muted} style={{ marginBottom: 14 }}>
              Writing down the rest…
            </T>
          ) : null}
          {said && !note.waiting ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <Button kind="primary" label="Add to page" onPress={add} style={{ flexGrow: 1 }} />
              <Button icon="sparkle" label="Study notes" onPress={study} style={{ flexGrow: 1, paddingHorizontal: 14 }} />
            </View>
          ) : null}
        </>
      ) : (
        <Press aria-hidden tabIndex={-1} onPress={onToggle} style={{ paddingRight: 8, marginTop: 4 }}>
          <T size={15} line={23} numberOfLines={2} selectable={false}>
            {said || 'Writing it down…'}
          </T>
        </Press>
      )}
    </View>
  );
}
