import { colors, type Me } from '@frog/core';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { api, ApiError } from '@/data/api';
import { useLibrary } from '@/data/library';
import { remote, useSession } from '@/data/session';
import { Avatar } from '@/ui/Avatar';
import { Button, LinkButton, Spinner } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Label, Problem } from '@/ui/Field';
import { Icon, type IconName } from '@/ui/Icon';
import { openDialog } from '@/ui/overlay';
import { T } from '@/ui/Text';
import { deleteAccount, editProfile, leaveAccount } from './account';
import { connectServer } from './Server';

function Row({ icon, lead, title, detail, children }: { icon?: IconName; lead?: ReactNode; title: string; detail?: string; children?: ReactNode }) {
  return (
    <View style={{ minHeight: 56, borderWidth: 1, borderColor: colors.border, borderRadius: 13, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {lead}
      {icon ? <Icon name={icon} /> : null}
      <View style={{ flex: 1 }}>
        <T line={22} numberOfLines={2}>
          {title}
        </T>
        {detail ? (
          <T size={14} color={colors.muted} numberOfLines={1}>
            {detail}
          </T>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: ok ? '#5fa845' : colors.record }} />
      <T bold size={15}>
        {label}
      </T>
    </View>
  );
}

function Settings({ close }: { close: () => void }) {
  const { user, own } = useSession();
  const { offline, ownProblem } = useLibrary();
  return (
    <Dialog title="Settings" onClose={close} footer={<Button kind="primary" label="Done" onPress={close} style={{ minWidth: 192 }} />}>
      <Label>Profile</Label>
      <Row lead={<Avatar name={user?.name || user?.email || '?'} size={36} />} title={user?.name || 'Add your name'} detail={user?.email}>
        <LinkButton label="Edit profile" onPress={editProfile} style={{ alignSelf: 'center' }} />
      </Row>
      <Label style={{ marginTop: 26 }}>Plan and billing</Label>
      <Row icon="sparkle" title="Free plan">
        <LinkButton label="Manage plan" onPress={() => openDialog((done) => <Plan close={done} />)} style={{ alignSelf: 'center' }} />
      </Row>
      <Label style={{ marginTop: 26 }}>Notebook storage</Label>
      <View style={{ gap: 10 }}>
        <Row icon="cloud" title="My Daily Frog cloud" detail={own ? 'Notebooks you made before' : undefined}>
          <Status ok={!offline} label={offline ? 'Offline' : 'Connected'} />
        </Row>
        {own ? (
          <Row icon="server" title={own.base.replace(/^https?:\/\//, '')} detail="New notebooks and uploads">
            <Status ok={!ownProblem} label={ownProblem ? 'Problem' : 'Connected'} />
          </Row>
        ) : null}
      </View>
      <LinkButton label={own ? 'Manage your own server' : 'Connect your own server'} after="external" onPress={connectServer} style={{ marginTop: 20 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 24, marginTop: 26, paddingTop: 18, borderTopWidth: 1, borderColor: '#e6ebe4' }}>
        <LinkButton label="Sign out" icon="signOut" size={15} onPress={() => void leaveAccount()} />
        <LinkButton label="Delete account" icon="trash" size={15} color={colors.record} onPress={deleteAccount} />
      </View>
    </Dialog>
  );
}

const size = (bytes: number): string => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1).replace('.0', '')} GB` : bytes >= 1024 ** 2 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${Math.ceil(bytes / 1024)} KB`);

function Meter({ label, used, limit, text }: { label: string; used: number; limit: number; text: string }) {
  const part = limit ? Math.min(1, used / limit) : 0;
  return (
    <View style={{ marginBottom: 20 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
        <T bold>{label}</T>
        <T color={colors.muted}>{text}</T>
      </View>
      <View role="progressbar" aria-label={label} aria-valuenow={Math.round(part * 100)} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: 4, backgroundColor: '#e8eee5', overflow: 'hidden' }}>
        <View style={{ height: 8, borderRadius: 4, width: `${Math.max(part * 100, used ? 2 : 0)}%`, backgroundColor: part > 0.9 ? colors.record : colors.primary }} />
      </View>
    </View>
  );
}

function Plan({ close }: { close: () => void }) {
  const [me, setMe] = useState<Me | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    api.me(remote('cloud')).then(setMe, (e: unknown) => setProblem(e instanceof ApiError ? e.message : 'Something went wrong.'));
  }, []);
  const u = me?.usage;
  return (
    <Dialog title="Free plan" onClose={close} width={520} footer={<Button kind="primary" label="Done" onPress={close} style={{ minWidth: 140 }} />}>
      <Problem>{problem}</Problem>
      {!u && !problem ? <Spinner /> : null}
      {u ? (
        <>
          <Meter label="Questions for Pip today" used={u.messagesToday} limit={u.messagesPerDay} text={`${u.messagesToday} of ${u.messagesPerDay}`} />
          <Meter label="Voice notes today" used={u.voiceMinutesToday} limit={u.voiceMinutesPerDay} text={`${Math.ceil(u.voiceMinutesToday)} of ${u.voiceMinutesPerDay} minutes`} />
          <Meter label="Pictures and files" used={u.storageBytes} limit={u.storageLimit} text={`${size(u.storageBytes)} of ${size(u.storageLimit)}`} />
          <T size={15} line={22} color={colors.muted}>
            {u.notebooks === 1 ? 'You have 1 notebook.' : `You have ${u.notebooks} notebooks.`} There is no limit on notebooks or pages. Questions and voice notes start again at midnight UTC. My Daily Frog has no paid plans, so there is nothing to pay.
          </T>
        </>
      ) : null}
    </Dialog>
  );
}

export function openSettings(): void {
  openDialog((close) => <Settings close={close} />);
}
