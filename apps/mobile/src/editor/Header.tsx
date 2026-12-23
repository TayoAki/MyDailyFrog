import { clock, colors } from '@frog/core';
import { useMemo, useRef } from 'react';
import { View, type ViewInstance } from 'react-native';
import { useStore } from 'zustand';
import { useLibrary } from '@/data/library';
import { useSession } from '@/data/session';
import { useBook } from '@/data/useNotebook';
import { voiceOf } from '@/data/voice';
import { shareNotebook } from '@/dialogs/Share';
import { useInsets } from '@/lib/insets';
import { useLayout } from '@/lib/layout';
import { openShelf } from '@/lib/open';
import { openAccountMenu, useUnread } from '@/shelf/accountMenu';
import { openNotebookMenu } from '@/shelf/notebookMenu';
import { Avatar } from '@/ui/Avatar';
import { Button, IconButton, LinkButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { toast } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import type { Editor } from './editor';
import { openPages } from './Rail';
import { UndoRedo } from './Toolbar';
import { useEditor, usePage } from './useEditor';

/** Whether the work is safe. */
function Saving({ editor, small }: { editor: Editor; small?: boolean }) {
  const saving = useBook(editor.notebook, (s) => s.saving);
  const problem = useBook(editor.notebook, (s) => s.problem);
  const role = useBook(editor.notebook, (s) => s.summary?.role);
  const size = small ? 12 : 15;
  if (role === 'viewer') {
    return (
      <T size={size} color={colors.muted} numberOfLines={1}>
        View only
      </T>
    );
  }
  const text = saving === 'saved' ? 'Saved' : saving === 'saving' ? 'Saving…' : saving === 'offline' ? 'Offline' : 'Not saved';
  const label = (
    <View role="status" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {saving === 'saving' ? null : <Icon name={saving === 'saved' ? 'check' : saving === 'offline' ? 'cloud' : 'warning'} size={small ? 13 : 16} color={saving === 'stuck' ? colors.record : colors.muted} />}
      <T size={size} color={saving === 'stuck' ? colors.record : colors.muted} numberOfLines={1} selectable={false}>
        {text}
      </T>
    </View>
  );
  if (saving === 'saved' || saving === 'saving') return label;
  return (
    <Press
      tip={saving === 'offline' ? 'Your changes are on this device and are sent when you are back online.' : (problem ?? 'Try again')}
      onPress={() => {
        toast(saving === 'offline' ? 'Your changes are on this device. They are sent when you are back online.' : (problem ?? 'Trying again…'), { tone: saving === 'stuck' ? 'error' : 'info' });
        void editor.notebook.sync();
      }}>
      {label}
    </Press>
  );
}

/** Leads to voice notes. While something is recorded it says so, also when the panel is closed. */
function VoiceButton({ editor, look }: { editor: Editor; look: 'wide' | 'icon' | 'only while recording' }) {
  const voice = useMemo(() => voiceOf(editor.notebook), [editor]);
  const mic = useStore(voice.store, (s) => (s.take ? s.mic : null));
  const seconds = useStore(voice.store, (s) => s.seconds);
  const open = useEditor(editor, (s) => s.panel === 'voice');
  const toggle = () => editor.setPanel(open ? null : 'voice');
  if (mic) {
    const color = mic === 'off' ? colors.muted : colors.record;
    const small = look !== 'wide';
    return (
      <Press tip={mic === 'off' ? 'Voice notes, the recording is paused' : 'Voice notes, recording'} aria-pressed={open} onPress={toggle} hover={{ backgroundColor: '#f8ebe7' }} style={{ height: small ? 40 : 48, minWidth: small ? 0 : 139, paddingHorizontal: small ? 9 : 20, borderRadius: 13, borderWidth: 1, borderColor: mic === 'off' ? colors.border : '#e6b9ad', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {mic === 'off' ? <Icon name="pause" size={14} color={color} /> : <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: color }} />}
        <T bold size={small ? 14 : 16} color={color} selectable={false} style={{ fontVariant: ['tabular-nums'] }}>
          {clock(seconds)}
        </T>
      </Press>
    );
  }
  if (look === 'only while recording') return null;
  if (look === 'icon') return <IconButton icon="mic" tip="Voice notes" active={open} onPress={toggle} />;
  return <Button label="Voice notes" aria-pressed={open} onPress={toggle} style={{ minWidth: 139, ...(open ? { backgroundColor: colors.mint, borderColor: colors.mint } : null) }} />;
}

export interface HeaderProps {
  editor: Editor;
  /** Set for somebody who followed a link and has not put the notebook on their shelf. */
  onKeep?: () => void;
}

/** The bar above a notebook. */
export function Header({ editor, onKeep }: HeaderProps) {
  const { width, size } = useLayout();
  const insets = useInsets();
  const summary = useBook(editor.notebook, (s) => s.summary);
  const pages = useBook(editor.notebook, (s) => s.pages);
  const canEdit = useBook(editor.notebook, () => editor.notebook.canEdit);
  const item = useLibrary((s) => s.items.find((n) => n.id === editor.notebook.id));
  const user = useSession((s) => (s.phase === 'in' ? s.user : null));
  const unread = useUnread();
  const page = usePage(editor);
  const panel = useEditor(editor, (s) => s.panel);
  const title = useRef<ViewInstance>(null);
  const avatar = useRef<ViewInstance>(null);
  const more = useRef<ViewInstance>(null);
  const name = summary?.title ?? '';

  const menu = () => title.current && item && openNotebookMenu(title.current, item, 'start');
  const share = summary?.role === 'owner' ? () => shareNotebook(summary) : null;
  const keepLabel = user ? 'Add to my shelf' : 'Sign in to keep it';
  const top = { backgroundColor: colors.white, borderBottomWidth: 1, borderColor: '#e6ebe4', paddingTop: insets.top, zIndex: 2 } as const;

  if (size === 'compact') {
    const at = pages.findIndex((p) => p.id === page?.id);
    return (
      <View style={top}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: 4 + insets.left, paddingRight: 8 + insets.right }}>
          <IconButton icon="left" tip="Shelf" size={40} onPress={openShelf} />
          <Press ref={title} disabled={!item} aria-haspopup="menu" aria-label={`Options for ${name}`} onPress={menu} style={{ flex: 1, opacity: 1, justifyContent: 'center', paddingRight: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <T bold size={16} numberOfLines={1} selectable={false} style={{ flexShrink: 1 }}>
                {name}
              </T>
              {item ? <Icon name="down" size={16} /> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <T size={12} color={colors.muted} numberOfLines={1} selectable={false}>
                {at + 1} of {pages.length} ·
              </T>
              <Saving editor={editor} small />
            </View>
          </Press>
          {user && canEdit ? <VoiceButton editor={editor} look="only while recording" /> : null}
          {canEdit ? <UndoRedo editor={editor} size={38} /> : null}
          <IconButton icon="pages" tip="Pages" size={40} onPress={() => openPages(editor)} />
          <Press ref={more} tip="Pip and voice notes" aria-haspopup="menu" onPress={() => (user && canEdit ? openMenu(more.current!, [
            { label: 'Ask Pip', icon: 'sparkle', run: () => editor.setPanel('pip') },
            { label: 'Voice notes', icon: 'mic', run: () => editor.setPanel('voice') },
          ], { align: 'end' }) : editor.setPanel('pip'))} style={{ width: 40, height: 40, borderRadius: 12, marginLeft: 4, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="sparkle" size={20} color={colors.white} />
          </Press>
        </View>
        {onKeep ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, height: 44, paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right, backgroundColor: colors.mint }}>
            <T size={14} numberOfLines={1} selectable={false} style={{ flexShrink: 1 }}>
              Shared with you
            </T>
            <LinkButton size={14} label={keepLabel} onPress={onKeep} style={{ alignSelf: 'center' }} />
          </View>
        ) : null}
      </View>
    );
  }

  const roomy = width >= 1180;
  return (
    <View style={top}>
      <View style={{ height: 82, flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: insets.left + (roomy ? 30 : 16), paddingRight: insets.right + (roomy ? 32 : 18) }}>
        {user ? (
          <Press tip="Back to the shelf" onPress={openShelf} hover={{ opacity: 0.7 }} style={{ flexDirection: 'row', alignItems: 'center', height: 44 }}>
            <Icon name="left" size={20} />
            <T size={18} selectable={false}>
              Shelf{roomy ? ' /' : ''}
            </T>
          </Press>
        ) : (
          <Press aria-label="My Daily Frog, start page" onPress={openShelf} hover={{ opacity: 0.7 }} style={{ height: 44, justifyContent: 'center' }}>
            <T font="serif" bold size={roomy ? 24 : 20} selectable={false}>
              My Daily Frog
            </T>
          </Press>
        )}
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: roomy ? 34 : 14, paddingLeft: roomy ? 40 : 10 }}>
          <Press ref={title} disabled={!item} aria-haspopup="menu" aria-label={`Options for ${name}`} onPress={menu} hover={{ backgroundColor: '#eef4e9' }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, borderRadius: 11, paddingHorizontal: 8, marginLeft: -8, opacity: 1, flexShrink: 1 }}>
            <T heading={1} bold size={18} numberOfLines={1} selectable={false} style={{ flexShrink: 1 }}>
              {name}
            </T>
            {item ? <Icon name="down" size={20} /> : null}
          </Press>
          <View style={{ minWidth: 70 }}>
            <Saving editor={editor} />
          </View>
        </View>
        {user && canEdit ? <VoiceButton editor={editor} look={roomy ? 'wide' : 'icon'} /> : null}
        {share ? roomy ? <Button label="Share" onPress={share} style={{ minWidth: 90 }} /> : <IconButton icon="share" tip="Share" onPress={share} /> : null}
        {onKeep ? <Button label={keepLabel} onPress={onKeep} /> : null}
        <Button kind="primary" icon="sparkle" label="Ask Pip" aria-pressed={panel === 'pip'} onPress={() => editor.setPanel(panel === 'pip' ? null : 'pip')} style={{ paddingHorizontal: 17 }} />
        {user ? (
          <Press ref={avatar} tip={unread ? `Your account, ${unread} new messages` : 'Your account'} aria-haspopup="menu" onPress={() => avatar.current && openAccountMenu(avatar.current)} style={{ borderRadius: 24, marginLeft: 2 }}>
            <Avatar name={user.name || user.email} size={48} dot={unread > 0} />
          </Press>
        ) : null}
      </View>
    </View>
  );
}
