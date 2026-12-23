import { colors, type LinkAccess, type NotebookSummary, type SharedPerson, type Sharing } from '@frog/core';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Platform, Share as NativeShare, View, type ViewInstance } from 'react-native';
import { api, ApiError } from '@/data/api';
import { introduce, placeOf } from '@/data/library';
import { remote as remoteAt, useSession } from '@/data/session';
import { useLive } from '@/lib/hooks';
import { useLayout } from '@/lib/layout';
import { Avatar } from '@/ui/Avatar';
import { Button, LinkButton, Spinner } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Input, Label, Problem, Select } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { complain, openDialog, toast } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { exportNotebook } from './Export';

const ROLES = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const;
const ACCESS: Record<LinkAccess, string> = { off: 'Off', view: 'Can view', edit: 'Can edit' };

function PersonRow({ person, you, onRole, onRemove }: { person: SharedPerson; you: boolean; onRole?: (role: 'editor' | 'viewer') => void; onRemove?: () => void }) {
  const node = useRef<ViewInstance>(null);
  const name = person.name || person.email;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingLeft: 12, paddingRight: 16 }}>
      <Avatar name={name} size={32} />
      <View style={{ flex: 1 }}>
        <T numberOfLines={1}>{you ? `${name} (you)` : name}</T>
        {person.name && !you && person.email ? (
          <T size={13} color={colors.muted} numberOfLines={1}>
            {person.email}
          </T>
        ) : null}
      </View>
      {onRole ? (
        <Press
          ref={node}
          aria-label={`${name}: ${ROLES[person.role]}`}
          aria-haspopup="menu"
          onPress={() =>
            node.current &&
            openMenu(
              node.current,
              [
                { label: 'Can edit', checked: person.role === 'editor', run: () => onRole('editor') },
                { label: 'Can view', checked: person.role === 'viewer', run: () => onRole('viewer') },
                'divider',
                { label: 'Remove', icon: 'close', danger: true, run: () => onRemove?.() },
              ],
              { align: 'end' },
            )
          }
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 40 }}>
          <T bold size={15} selectable={false}>
            {ROLES[person.role]}
          </T>
          <Icon name="down" size={18} />
        </Press>
      ) : (
        <T bold size={15} color={colors.muted}>
          {ROLES[person.role]}
        </T>
      )}
    </View>
  );
}

function Share({ summary, close }: { summary: NotebookSummary; close: () => void }) {
  const { compact } = useLayout();
  const place = placeOf(summary.id);
  const r = remoteAt(place);
  const { user, own } = useSession();
  const me = place === 'own' ? own?.email : user?.email;
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [email, setEmail, typed] = useLive('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [busy, setBusy, working] = useLive(false);
  const [problem, setProblem] = useState('');
  const [failed, setFailed] = useState('');
  const mine = sharing?.role === 'owner';
  // The server also serves the app for browsers, so a link works for people who do not have the app.
  const url = sharing?.link.token && sharing.link.access !== 'off' ? `${Platform.OS === 'web' && place === 'cloud' ? location.origin : r.base}/s/${sharing.link.token}` : null;

  useEffect(() => {
    introduce(summary.id)
      .then(() => api.sharing(remoteAt(place), summary.id))
      .then(setSharing, (e: unknown) => setFailed(e instanceof ApiError ? e.message : 'Something went wrong.'));
  }, [place, summary.id]);

  const invite = async () => {
    if (working()) return;
    const address = typed().trim();
    if (!/^\S+@\S+\.\S+$/.test(address)) return setProblem('Enter an email address, for example mika@example.com.');
    setBusy(true);
    setProblem('');
    try {
      const { emailed, ...next } = await api.invite(r, summary.id, address, role);
      setSharing(next);
      setEmail('');
      toast(emailed ? `We sent an invitation to ${address}.` : `${address} can open this notebook after signing in with that address.`);
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const change = async (work: () => Promise<Partial<Sharing>>) => {
    try {
      const next = await work();
      setSharing((s) => s && { ...s, ...next });
    } catch (error) {
      complain(error);
    }
  };

  const setAccess = (access: LinkAccess) => change(async () => ({ link: await api.setLink(r, summary.id, access) }));
  const send = async () => {
    if (!url) return;
    if (Platform.OS === 'web') {
      await Clipboard.setStringAsync(url);
      toast('The link is copied.');
    } else {
      await NativeShare.share({ message: `${summary.title}\n${url}` });
    }
  };

  return (
    <Dialog title={`Share ${summary.title}`} onClose={close} footer={<Button kind="primary" label="Done" onPress={close} style={{ minWidth: 192 }} />}>
      {failed ? <Problem>{failed}</Problem> : null}
      {!sharing && !failed ? <Spinner /> : null}
      {sharing ? (
        <>
          {mine ? (
            <>
              <Label>Invite by email</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                <Input name="Email address" placeholder="Email address" value={email} onChangeText={(v) => (setEmail(v), setProblem(''))} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={invite} box={{ flexGrow: 1, flexBasis: compact ? '100%' : 200 }} />
                <Select
                  name="What they can do"
                  value={ROLES[role]}
                  onOpen={(anchor) =>
                    openMenu(anchor, [
                      { label: 'Can edit', detail: 'Draw, write and ask Pip', checked: role === 'editor', run: () => setRole('editor') },
                      { label: 'Can view', detail: 'Read only', checked: role === 'viewer', run: () => setRole('viewer') },
                    ])
                  }
                  style={{ width: 134, flexGrow: compact ? 1 : 0 }}
                />
                <Button kind="primary" label="Invite" busy={busy} disabled={!email.trim()} onPress={invite} />
              </View>
              <Problem>{problem}</Problem>
            </>
          ) : null}
          <Label style={{ marginTop: mine ? 26 : 0 }}>People with access</Label>
          <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 13, paddingVertical: 4 }}>
            <PersonRow person={{ email: sharing.owner.email ?? '', name: sharing.owner.name, role: 'owner' }} you={mine} />
            {sharing.people.map((p) => (
              <PersonRow
                key={p.email}
                person={p}
                you={p.email === me}
                onRole={mine ? (next) => change(() => api.invite(r, summary.id, p.email, next)) : undefined}
                onRemove={mine ? () => change(async () => (await api.removePerson(r, summary.id, p.email), { people: sharing.people.filter((q) => q !== p) })) : undefined}
              />
            ))}
          </View>
          {mine ? (
            <>
              <Label style={{ marginTop: 26 }}>Link access</Label>
              <Select
                name="Anyone with the link"
                icon="link"
                value={sharing.link.access === 'off' ? 'Only the people above' : `Anyone with the link · ${ACCESS[sharing.link.access]}`}
                onOpen={(anchor) =>
                  openMenu(
                    anchor,
                    [
                      { label: 'Only the people above', checked: sharing.link.access === 'off', run: () => void setAccess('off') },
                      { label: 'Anyone with the link can view', checked: sharing.link.access === 'view', run: () => void setAccess('view') },
                      { label: 'Anyone with the link can edit', checked: sharing.link.access === 'edit', run: () => void setAccess('edit') },
                      ...(sharing.link.token ? (['divider', { label: 'Make a new link', detail: 'The old one stops working', icon: 'refresh', run: () => void change(async () => ({ link: await api.setLink(r, summary.id, sharing.link.access, true) })) }] as const) : []),
                    ],
                    { width: compact ? 300 : 340 },
                  )
                }
              />
              {url ? (
                <T size={15} line={22} color={colors.muted} style={{ marginTop: 10 }}>
                  Anyone who receives this link can {sharing.link.access === 'edit' ? 'read and change' : 'read'} {summary.pageCount === 1 ? 'the page' : `all ${summary.pageCount} pages`}.
                </T>
              ) : null}
            </>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 28, marginTop: 20 }}>
            {url ? <LinkButton label={Platform.OS === 'web' ? 'Copy link' : 'Send link'} icon="link" onPress={() => void send().catch(complain)} /> : null}
            <LinkButton label="Export a copy" after="external" onPress={() => exportNotebook(summary)} />
          </View>
        </>
      ) : null}
    </Dialog>
  );
}

export function shareNotebook(summary: NotebookSummary): void {
  openDialog((close) => <Share summary={summary} close={close} />);
}
