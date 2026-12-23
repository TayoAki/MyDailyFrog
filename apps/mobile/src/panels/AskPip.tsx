import { colors, type ChatMode, type Draft } from '@frog/core';
import { useCallback, useMemo, useRef } from 'react';
import { View, type ViewInstance } from 'react-native';
import { useStore } from 'zustand';
import { chatOf } from '@/data/chat';
import { useSession } from '@/data/session';
import { useBook } from '@/data/useNotebook';
import { schedulePip } from '@/dialogs/Schedule';
import type { Editor } from '@/editor/editor';
import { usePage } from '@/editor/useEditor';
import { useLayout } from '@/lib/layout';
import { openPlan } from '@/lib/open';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { PanelTop } from './PanelTop';
import { putOnPage } from './putOnPage';
import { Talk } from './Talk';

export interface AskPipProps {
  editor: Editor;
  /** Set for somebody who followed a link and has no account here. */
  onSignIn?: () => void;
}

export function AskPip({ editor, onSignIn }: AskPipProps) {
  useSession((s) => s.phase);
  const close = () => editor.setPanel(null);
  if (editor.notebook.remote.token) return <AboutPages editor={editor} close={close} />;
  return (
    <View style={{ flex: 1 }}>
      <PanelTop title="Ask Pip" onClose={close} />
      <View style={{ paddingHorizontal: 30, paddingTop: 20, gap: 22 }}>
        <T size={17} line={29}>
          Pip can explain these pages, look things up and quiz you. Sign in to ask your first question.
        </T>
        {onSignIn ? <Button kind="primary" label="Sign in" onPress={onSignIn} style={{ alignSelf: 'flex-start', minWidth: 160 }} /> : null}
      </View>
    </View>
  );
}

const IDEAS: Record<ChatMode, { full: string[]; blank: string[] }> = {
  ask: {
    full: ['Turn this page into study notes', 'Draw a diagram of this', 'Quiz me on this page', 'Plan when to study this'],
    blank: ['Draw a frog on a lily pad', 'Plan a week of studying with me', 'Explain photosynthesis with a diagram', 'Make a packing checklist'],
  },
  research: {
    full: ['Find a source for what is on this page', 'What is new about this topic?', 'Check the numbers on this page'],
    blank: ['Why do frogs croak at night?', 'What is new in space this month?', 'How do plants make oxygen?'],
  },
};

/** The conversation about one notebook. */
function AboutPages({ editor, close }: { editor: Editor; close: () => void }) {
  const chat = useMemo(() => chatOf(editor.notebook), [editor]);
  const mode = useStore(chat.store, (s) => s.mode);
  const whole = useStore(chat.store, (s) => s.whole);
  const page = usePage(editor);
  const pages = useBook(editor.notebook, (s) => s.pages);
  const canEdit = useBook(editor.notebook, () => editor.notebook.canEdit);
  const blank = useBook(editor.notebook, (s) => !page || !s.elements[page.id]?.length);
  const { compact } = useLayout();
  const where = useRef<ViewInstance>(null);
  const number = pages.findIndex((p) => p.id === page?.id) + 1;
  const put = useCallback(
    (draft: Draft) => {
      putOnPage(editor, draft);
      // On a phone the panel covers the page.
      if (compact) editor.setPanel(null);
    },
    [editor, compact],
  );

  return (
    <Talk
      chat={chat}
      pageId={page?.id ?? null}
      title="Ask Pip"
      onClose={close}
      stays="Everything on your pages stays."
      intro="Pip reads the page you are on. Ask a question, or try one of these."
      ideas={IDEAS[mode][blank ? 'blank' : 'full']}
      placeholder={whole ? 'Ask about all pages…' : 'Ask about this page…'}
      put={canEdit ? put : null}
      attach={canEdit}
      onShowPlan={(day) => openPlan(day ?? undefined)}
      tools={
        canEdit && !editor.notebook.remote.link ? (
          <>
            <T size={17} color={colors.muted} selectable={false}>
              /
            </T>
            <Press onPress={() => schedulePip(editor, chat.state.text)} hover={{ opacity: 0.7 }} style={{ height: 34, justifyContent: 'center', paddingHorizontal: 5 }}>
              <T size={17} selectable={false}>
                Schedule
              </T>
            </Press>
          </>
        ) : null
      }
      scope={
        <Press
          ref={where}
          aria-label={`Pip reads ${whole ? 'all pages' : `page ${number}`}`}
          aria-haspopup="menu"
          onPress={() =>
            openMenu(
              where.current!,
              [
                { label: 'This page', detail: 'Pip also sees drawings and handwriting', checked: !whole, run: () => chat.set({ whole: false }) },
                { label: 'All pages', detail: 'Only what is typed', checked: whole, run: () => chat.set({ whole: true }) },
              ],
              { align: 'end', width: 290 },
            )
          }
          hover={{ opacity: 0.7 }}
          style={{ flexDirection: 'row', alignItems: 'center', height: 34, gap: 1 }}>
          <T size={15} color={colors.muted} numberOfLines={1} selectable={false}>
            {whole ? 'All pages' : `Page ${number}`}
          </T>
          <Icon name="down" size={16} color={colors.muted} />
        </Press>
      }
    />
  );
}
