import { colors, type Id } from '@frog/core';
import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Linking, Platform, View, type ViewStyle } from 'react-native';
import type { Notebook } from '@/data/notebook';
import { useSession } from '@/data/session';
import { useBook } from '@/data/useNotebook';
import { leaveVoice, voiceOf } from '@/data/voice';
import { useTitle } from '@/lib/hooks';
import { useInsets } from '@/lib/insets';
import { useCovered } from '@/lib/keyboard';
import { useLayout } from '@/lib/layout';
import { openShelf } from '@/lib/open';
import { AskPip } from '@/panels/AskPip';
import { VoiceNotes } from '@/panels/VoiceNotes';
import { Behind } from '@/ui/Behind';
import { Button, Spinner } from '@/ui/Button';
import { complain, toast } from '@/ui/overlay';
import { Pip } from '@/ui/Pip';
import { T } from '@/ui/Text';
import { Camera } from './camera';
import { useClipboard } from './clipboard';
import { Editor } from './editor';
import { Header, type HeaderProps } from './Header';
import { lastPage, rememberPage } from './places';
import { Rail } from './Rail';
import { useShortcuts } from './shortcuts';
import { Stage } from './Stage';
import { BottomBar } from './Toolbar';
import { loadTools } from './tools';
import { useEditor, usePage } from './useEditor';

/** Says why there is no notebook to see. */
export function Nothing({ title, body, action }: { title: string; body: string; action?: { label: string; run: () => void } }) {
  const signedIn = useSession((s) => s.phase === 'in');
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10, backgroundColor: colors.shelf }}>
      <Pip size={120} />
      <T heading={1} font="serif" bold size={28} line={36} center>
        {title}
      </T>
      <T color={colors.muted} line={24} center style={{ maxWidth: 420 }}>
        {body}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12, marginTop: 14 }}>
        {action ? <Button kind="primary" label={action.label} onPress={action.run} /> : null}
        <Button label={signedIn ? 'Back to the shelf' : 'Go to My Daily Frog'} onPress={openShelf} />
      </View>
    </View>
  );
}

export interface NotebookViewProps extends Pick<HeaderProps, 'onKeep'> {
  notebook: Notebook;
  pageId?: Id;
  /** Set for somebody who followed a link and has no account here. */
  onSignIn?: () => void;
}

/** A notebook on screen, for its owner as well as for somebody who followed a link. */
export function NotebookView(props: NotebookViewProps) {
  const { notebook } = props;
  const status = useBook(notebook, (s) => s.status);
  const problem = useBook(notebook, (s) => s.problem);
  if (status === 'ready') return <Open key={notebook.id} {...props} />;
  if (status === 'opening') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.desk }}>
        <Spinner label="Opening the notebook…" />
      </View>
    );
  }
  if (status === 'missing') return <Nothing title="This notebook is not here" body="It was deleted, or it is no longer shared with you." />;
  return <Nothing title="The notebook did not open" body={problem ?? 'Check your internet connection. Notebooks you have opened before also open without it.'} action={{ label: 'Try again', run: () => void notebook.sync() }} />;
}

function Open({ notebook, pageId, onKeep, onSignIn }: NotebookViewProps) {
  const [{ editor, camera }] = useState(() => {
    const camera = new Camera();
    const editor = new Editor(notebook, () => camera.zoom, pageId ?? lastPage(notebook.id));
    editor.openLink = (url) => void Linking.openURL(url).catch(complain);
    return { editor, camera };
  });
  const { size, width } = useLayout();
  const insets = useInsets();
  const panel = useEditor(editor, (s) => s.panel);
  const page = usePage(editor);
  const title = useBook(notebook, (s) => s.summary?.title ?? '');
  const canEdit = useBook(notebook, () => notebook.canEdit);
  const gone = useBook(notebook, (s) => Boolean(s.summary?.trashedAt) && s.summary?.role === 'owner');
  const compact = size === 'compact';

  useEffect(() => void loadTools(), []);
  // A message about a finished task leads to its page, also when the notebook is open already.
  useEffect(() => {
    if (pageId && editor.state.pageId !== pageId) editor.go(pageId);
  }, [editor, pageId]);
  useEffect(() => {
    if (page) rememberPage(notebook.id, page.id);
  }, [notebook, page]);
  useEffect(() => {
    if (gone) openShelf();
  }, [gone]);
  useEffect(() => {
    if (!notebook.canEdit || !notebook.remote.token) return;
    void voiceOf(notebook).resume();
    return () =>
      void leaveVoice(notebook.id).then((saved) => {
        if (saved) toast(`Your recording is in “${notebook.state.summary?.title ?? 'the notebook'}”, under Voice notes.`);
      });
  }, [notebook]);
  // The back button of Android leaves the panel before it leaves the notebook.
  useEffect(() => {
    if (!panel || Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      editor.setPanel(null);
      return true;
    });
    return () => back.remove();
  }, [editor, panel]);
  useTitle(page?.title ? `${page.title} · ${title}` : title);
  useShortcuts(editor, camera, true);
  useClipboard(editor);

  const side = panel === 'pip' ? <AskPip editor={editor} onSignIn={onSignIn} /> : panel === 'voice' ? <VoiceNotes editor={editor} /> : null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.desk }}>
      <Behind hidden={side !== null && compact}>
        <Header editor={editor} onKeep={onKeep} />
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {compact || (size === 'medium' && side) ? null : <Rail editor={editor} inset={insets.left} />}
          <View style={{ flex: 1 }}>
            <Stage editor={editor} camera={camera} compact={compact} />
            {compact && canEdit ? <BottomBar editor={editor} width={width - insets.left - insets.right} inset={insets.bottom} /> : null}
          </View>
          {side && !compact ? <Side style={{ width: 370 + insets.right, paddingRight: insets.right, borderLeftWidth: 1, borderColor: '#e0e7de' }}>{side}</Side> : null}
        </View>
      </Behind>
      {side && compact ? <Side style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 3, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>{side}</Side> : null}
    </View>
  );
}

/** The panel beside the page, or over it on a phone. The question is asked at its lower end, right above the keyboard. */
function Side({ style, children }: { style: ViewStyle; children: ReactNode }) {
  const insets = useInsets();
  const covered = useCovered();
  return <View style={[style, { backgroundColor: colors.white, paddingBottom: covered || insets.bottom }]}>{children}</View>;
}
