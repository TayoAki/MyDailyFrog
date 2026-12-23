import { colors, type ChatMessage, type ChatMode, type Id, type Source } from '@frog/core';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, View, type ScrollViewInstance, type TextInputInstance, type ViewInstance } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useStore } from 'zustand';
import { chatOf, MAX_FILES, type Chat, type Pending } from '@/data/chat';
import { useSession } from '@/data/session';
import { useBook } from '@/data/useNotebook';
import { schedulePip } from '@/dialogs/Schedule';
import type { Editor } from '@/editor/editor';
import { usePage } from '@/editor/useEditor';
import { pickFiles, type FileFrom } from '@/lib/attachments';
import { family } from '@/lib/family';
import { DISMISS_KEYBOARD } from '@/lib/keyboard';
import { useLayout } from '@/lib/layout';
import { hasCamera } from '@/lib/pictures';
import { Button, IconButton, LinkButton, Spinner } from '@/ui/Button';
import { confirm } from '@/ui/Dialog';
import { Input } from '@/ui/Field';
import { Icon, type IconName } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { complain } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { DraftCard } from './DraftCard';
import { PanelTop } from './PanelTop';
import { citation, putOnPage } from './putOnPage';

/** With a mouse there is also a keyboard, so Return sends and the cursor may wait in the field. */
const desk = Platform.OS === 'web' && typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

export interface AskPipProps {
  editor: Editor;
  /** Set for somebody who followed a link and has no account here. */
  onSignIn?: () => void;
}

export function AskPip({ editor, onSignIn }: AskPipProps) {
  useSession((s) => s.phase);
  const close = () => editor.setPanel(null);
  if (editor.notebook.remote.token) return <Talk editor={editor} close={close} />;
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

// The conversation

function Talk({ editor, close }: { editor: Editor; close: () => void }) {
  const chat = useMemo(() => chatOf(editor.notebook), [editor]);
  const messages = useStore(chat.store, (s) => s.messages);
  const problem = useStore(chat.store, (s) => s.problem);
  const pending = useStore(chat.store, (s) => s.pending);
  const failed = useStore(chat.store, (s) => s.failed);
  const mode = useStore(chat.store, (s) => s.mode);
  const { compact, width } = useLayout();
  const list = useRef<ScrollViewInstance>(null);
  const more = useRef<ViewInstance>(null);
  /** The newest line is in sight, so it should stay there. */
  const atEnd = useRef(true);
  const lastY = useRef(0);
  const [room, setRoom] = useState(compact ? width - 40 : 320);

  useEffect(() => void chat.refresh(), [chat]);
  useEffect(() => {
    // Whoever has just asked wants to see the answer.
    if (pending?.question) atEnd.current = true;
  }, [pending?.question]);

  const follow = () => {
    if (atEnd.current) list.current?.scrollToEnd({ animated: false });
  };
  const empty = messages?.length === 0 && !pending && !failed;
  return (
    <View style={{ flex: 1 }}>
      <PanelTop title={mode === 'research' ? 'Web research' : 'Ask Pip'} onClose={close}>
        {messages?.length ? (
          <IconButton
            ref={more}
            icon="more"
            tip="Options for this chat"
            size={40}
            iconSize={20}
            aria-haspopup="menu"
            onPress={() =>
              openMenu(more.current!, [{ label: 'Clear this chat', icon: 'trash', danger: true, run: () => confirm({ title: 'Clear this chat?', body: 'Pip forgets what you talked about in this notebook. Everything on your pages stays.', action: 'Clear', danger: true, run: () => chat.clear() }) }], { align: 'end' })
            }
          />
        ) : null}
      </PanelTop>
      <ScrollView
        ref={list}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingLeft: 20, paddingRight: compact ? 20 : 29, paddingTop: 22, paddingBottom: 26 }}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          // The list also gets further from its end by growing. Only going up means that someone wants to read there.
          if (contentSize.height - contentOffset.y - layoutMeasurement.height < 70) atEnd.current = true;
          else if (contentOffset.y < lastY.current - 2) atEnd.current = false;
          lastY.current = contentOffset.y;
        }}
        scrollEventThrottle={32}
        onContentSizeChange={follow}
        onLayout={follow}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={DISMISS_KEYBOARD}>
        <View onLayout={(e) => setRoom(Math.round(e.nativeEvent.layout.width))}>
          {messages?.map((m, i) => (m.role === 'user' ? <Asked key={m.id} text={m.text} files={m.attachments} whole={m.pageId === null} /> : <Answer key={m.id} message={m} question={messages[i - 1]?.text ?? ''} editor={editor} chat={chat} room={room} />))}
          {pending ? (
            <>
              <Asked text={pending.question.text} files={pending.question.attachments} whole={pending.question.pageId === null} />
              <Coming pending={pending} />
            </>
          ) : null}
          {failed ? (
            <>
              <Asked text={failed.question.text} files={failed.question.attachments} whole={failed.question.pageId === null} />
              <View role="alert" style={{ paddingHorizontal: 10, marginBottom: 34, gap: 14 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Icon name="warning" size={20} color={colors.record} />
                  <T line={24} color={colors.record} style={{ flex: 1 }}>
                    {failed.message}
                  </T>
                </View>
                <LinkButton icon="refresh" label="Try again" onPress={() => chat.again()} />
              </View>
            </>
          ) : null}
          {!messages && !pending ? (
            problem ? (
              <View style={{ paddingHorizontal: 10, gap: 14 }}>
                <T size={17} line={27} color={colors.muted}>
                  {problem}
                </T>
                <LinkButton icon="refresh" label="Try again" onPress={() => void chat.refresh()} />
              </View>
            ) : (
              <Spinner />
            )
          ) : null}
          {empty ? <Ideas editor={editor} chat={chat} mode={mode} /> : null}
        </View>
      </ScrollView>
      <Composer editor={editor} chat={chat} />
    </View>
  );
}

const Asked = memo(function Asked({ text, files, whole }: { text: string; files: { id: Id; name: string; kind: 'pdf' | 'image' }[]; whole: boolean }) {
  return (
    <View style={{ backgroundColor: '#edf5e8', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 34 }}>
      <T size={17} line={29} selectable>
        {text}
      </T>
      {files.length ? (
        <View style={{ marginTop: 14 }}>
          {files.map((f) => (
            <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 29 }}>
              <Icon name={f.kind === 'pdf' ? 'document' : 'image'} size={18} weight={1.3} />
              <T size={17} numberOfLines={1} style={{ flex: 1 }}>
                {f.name}
              </T>
            </View>
          ))}
        </View>
      ) : null}
      {whole ? (
        <T size={13} color={colors.muted} style={{ marginTop: 4, marginBottom: 2 }}>
          About all pages
        </T>
      ) : null}
    </View>
  );
});

function Said({ label, text, children }: { label: string; text: string; children?: ReactNode }) {
  return (
    <View style={{ paddingHorizontal: 10, marginBottom: 26 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: -2, marginBottom: 14 }}>
        <Icon name="sparkle" size={17} />
        <T bold size={18} line={24}>
          {label}
        </T>
      </View>
      {text ? (
        <T size={17} line={29} selectable>
          {text}
        </T>
      ) : null}
      {children}
    </View>
  );
}

const Answer = memo(function Answer({ message, question, editor, chat, room }: { message: ChatMessage; question: string; editor: Editor; chat: Chat; room: number }) {
  const canEdit = useBook(editor.notebook, () => editor.notebook.canEdit);
  const { compact } = useLayout();
  const { draft, sources, added } = message;
  const offer = draft ?? (sources.length && message.text ? citation(question, message) : null);
  const label = draft ? (draft.placement === 'new_page' ? 'Add as a new page' : 'Add to page') : 'Insert with citation';
  const put = () => {
    putOnPage(editor, offer!);
    chat.markAdded(message.id);
    // On a phone the panel covers the page.
    if (compact) editor.setPanel(null);
  };
  return (
    <View style={{ marginBottom: 34 }}>
      <Said label={message.mode === 'research' ? 'Research complete' : 'Pip'} text={message.text} />
      {draft ? <DraftCard draft={draft} width={room} add={canEdit ? { label, run: put } : null} /> : null}
      {sources.length ? <Sources sources={sources} gap={draft !== null} /> : null}
      {offer && canEdit ? (
        added ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 16, marginLeft: 10, height: 36 }}>
            <View role="status" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="check" size={20} color={colors.primary} />
              <T bold>Added</T>
            </View>
            <LinkButton label="Add again" color={colors.muted} onPress={put} style={{ alignSelf: 'center' }} />
          </View>
        ) : (
          <Button kind="primary" label={label} onPress={put} style={{ width: 230, marginLeft: 5, marginTop: 17, paddingHorizontal: 18, justifyContent: 'flex-start' }} />
        )
      ) : null}
    </View>
  );
});

const SHOWN = 3;

function Sources({ sources, gap }: { sources: Source[]; gap: boolean }) {
  const [all, setAll] = useState(false);
  return (
    <View style={{ gap: 8, marginTop: gap ? 14 : 0 }}>
      {(all ? sources : sources.slice(0, SHOWN)).map((s) => (
        <Press
          key={s.url}
          role="link"
          aria-label={`${s.site}, ${s.title}`}
          onPress={() => void Linking.openURL(s.url).catch(complain)}
          hover={{ backgroundColor: '#f3f1e6' }}
          style={{ backgroundColor: colors.cream, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 9 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <T size={17} line={29} numberOfLines={1} style={{ flexShrink: 1 }}>
              {s.site}
            </T>
            <Icon name="external" size={18} />
          </View>
          <T size={17} line={29} numberOfLines={3}>
            {s.title}
          </T>
        </Press>
      ))}
      {sources.length > SHOWN && !all ? <LinkButton label={`${sources.length - SHOWN} more`} after="down" size={15} onPress={() => setAll(true)} style={{ marginLeft: 10 }} /> : null}
    </View>
  );
}

function Coming({ pending }: { pending: Pending }) {
  const { doing, detail, text, question } = pending;
  const now = doing === 'drawing' ? 'Putting it on paper…' : doing === 'searching' ? (detail ? `Searching for “${detail}”…` : 'Searching the web…') : text ? '' : question.pageId ? 'Reading the page…' : 'Reading the notebook…';
  return (
    <Said label={question.mode === 'research' ? 'Researching' : 'Pip'} text={text}>
      {now ? <Doing label={now} below={Boolean(text)} /> : null}
    </Said>
  );
}

function Doing({ label, below }: { label: string; below: boolean }) {
  const still = useReducedMotion();
  const glow = useSharedValue(1);
  useEffect(() => {
    if (!still) glow.value = withRepeat(withTiming(0.35, { duration: 700 }), -1, true);
  }, [glow, still]);
  const style = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View role="status" style={[{ marginTop: below ? 10 : 0 }, style]}>
      <T size={17} line={29} color={colors.muted}>
        {label}
      </T>
    </Animated.View>
  );
}

// Before the first question

const IDEAS: Record<ChatMode, { full: string[]; blank: string[] }> = {
  ask: {
    full: ['Turn this page into study notes', 'Draw a diagram of this', 'Quiz me on this page', 'Check this page for mistakes'],
    blank: ['Draw a frog on a lily pad', 'Plan a week of studying with me', 'Explain photosynthesis with a diagram', 'Make a packing checklist'],
  },
  research: {
    full: ['Find a source for what is on this page', 'What is new about this topic?', 'Check the numbers on this page'],
    blank: ['Why do frogs croak at night?', 'What is new in space this month?', 'How do plants make oxygen?'],
  },
};

function Ideas({ editor, chat, mode }: { editor: Editor; chat: Chat; mode: ChatMode }) {
  const page = usePage(editor);
  const blank = useBook(editor.notebook, (s) => !page || !s.elements[page.id]?.length);
  return (
    <View style={{ paddingHorizontal: 10 }}>
      <T size={17} line={29}>
        {mode === 'research' ? 'Pip looks things up for you and says where the answer comes from.' : 'Pip reads the page you are on. Ask a question, or try one of these.'}
      </T>
      <View style={{ marginTop: 22, gap: 10 }}>
        {IDEAS[mode][blank ? 'blank' : 'full'].map((idea) => (
          <Press key={idea} onPress={() => chat.ask(page?.id ?? null, idea)} hover={{ backgroundColor: '#f3f7f0' }} style={{ borderWidth: 1, borderColor: '#d8e1d5', borderRadius: 13, paddingHorizontal: 14, paddingVertical: 11 }}>
            <T line={23} selectable={false}>
              {idea}
            </T>
          </Press>
        ))}
      </View>
    </View>
  );
}

// Asking

function Composer({ editor, chat }: { editor: Editor; chat: Chat }) {
  const text = useStore(chat.store, (s) => s.text);
  const mode = useStore(chat.store, (s) => s.mode);
  const whole = useStore(chat.store, (s) => s.whole);
  const files = useStore(chat.store, (s) => s.files);
  const busy = useStore(chat.store, (s) => s.pending !== null);
  const page = usePage(editor);
  const pages = useBook(editor.notebook, (s) => s.pages);
  const canEdit = useBook(editor.notebook, () => editor.notebook.canEdit);
  const { compact } = useLayout();
  const field = useRef<TextInputInstance>(null);
  const clip = useRef<ViewInstance>(null);
  const where = useRef<ViewInstance>(null);
  const research = mode === 'research';
  const number = pages.findIndex((p) => p.id === page?.id) + 1;
  const ready = text.trim() !== '' && files.every((f) => f.ready);
  const placeholder = whole ? 'Ask about all pages…' : 'Ask about this page…';

  const send = () => {
    if (!ready || busy) return;
    // The on-screen keyboard would cover half of the answer.
    if (!desk) field.current?.blur();
    chat.ask(page?.id ?? null);
  };
  const attach = async (from: FileFrom) => {
    try {
      const picked = await pickFiles(from);
      // The question about it comes next.
      if (desk) field.current?.focus();
      await chat.attach(picked);
    } catch (error) {
      complain(error);
    }
  };
  const option = (label: string, icon: IconName, from: FileFrom) => ({ label, icon, run: () => void attach(from) });

  return (
    <View style={{ paddingLeft: compact ? 16 : 25, paddingRight: compact ? 16 : 34, paddingTop: 6, paddingBottom: compact ? 12 : 26 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 40, marginBottom: 6 }}>
        <Press
          role="switch"
          aria-checked={research}
          tip={research ? 'Back to asking about your notes' : 'Let Pip search the web'}
          onPress={() => {
            chat.set({ mode: research ? 'ask' : 'research' });
            if (desk) field.current?.focus();
          }}
          hover={{ opacity: 0.7 }}
          style={{ height: 34, justifyContent: 'center', paddingHorizontal: research ? 10 : 5, marginLeft: research ? -5 : 0, borderRadius: 10, backgroundColor: research ? colors.mint : 'transparent' }}>
          <T size={17} selectable={false}>
            Web research
          </T>
        </Press>
        {canEdit && !editor.notebook.remote.link ? (
          <>
            <T size={17} color={colors.muted} selectable={false}>
              /
            </T>
            <Press onPress={() => schedulePip(editor, text)} hover={{ opacity: 0.7 }} style={{ height: 34, justifyContent: 'center', paddingHorizontal: 5 }}>
              <T size={17} selectable={false}>
                Schedule
              </T>
            </Press>
          </>
        ) : null}
        <View style={{ flex: 1 }} />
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
      </View>
      {files.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          {files.map((f) => (
            <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, borderRadius: 10, backgroundColor: '#edf5e8', paddingLeft: 10, maxWidth: '100%' }}>
              {f.ready ? <Icon name={f.kind === 'pdf' ? 'document' : 'image'} size={17} weight={1.3} /> : <ActivityIndicator size="small" color={colors.primary} />}
              <T size={15} numberOfLines={1} style={{ flexShrink: 1 }}>
                {f.name}
              </T>
              <IconButton icon="close" tip={`Remove ${f.name}`} size={32} iconSize={15} onPress={() => chat.detach(f.id)} />
            </View>
          ))}
        </View>
      ) : null}
      <Input
        ref={field}
        name={placeholder}
        placeholder={placeholder}
        placeholderTextColor={colors.ink}
        value={text}
        onChangeText={(value) => chat.set({ text: value })}
        grow={161}
        maxLength={20_000}
        autoFocus={desk}
        onKeyPress={(e) => {
          const key = e.nativeEvent as unknown as KeyboardEvent;
          if (!desk || key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
          e.preventDefault();
          send();
        }}
        style={{ fontFamily: family('sans', text ? 400 : 700), paddingLeft: 17, paddingRight: 4 }}
        box={{ alignItems: 'flex-end', paddingRight: 5 }}
        after={
          <>
            {canEdit ? (
              <IconButton
                ref={clip}
                icon="attach"
                tip="Let Pip read a PDF or a picture"
                size={36}
                iconSize={21}
                disabled={files.length >= MAX_FILES}
                onPress={() => {
                  if (!hasCamera) void attach('any');
                  else openMenu(clip.current!, [option('Choose a PDF', 'document', 'files'), option('Choose a picture', 'image', 'photos'), option('Take a photo', 'camera', 'camera')], { align: 'end' });
                }}
                style={{ marginBottom: 5 }}
              />
            ) : null}
            {busy ? (
              <IconButton icon="stop" tip="Stop" size={36} color={colors.record} onPress={() => chat.cancel()} style={{ marginBottom: 5 }} />
            ) : (
              <Press tip="Ask" disabled={!ready} onPress={send} hover={{ backgroundColor: '#0f4030' }} style={{ width: 36, height: 36, marginBottom: 5, marginLeft: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: ready ? colors.primary : 'transparent', opacity: 1 }}>
                <Icon name="arrowUp" size={21} color={ready ? colors.white : colors.ink} weight={2.1} />
              </Press>
            )}
          </>
        }
      />
    </View>
  );
}
