import { colors } from '@frog/core';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '@/data/api';
import { connectOwn, disconnectOwn, sameServer, useLibrary } from '@/data/library';
import { testServer, useSession, type OwnServer } from '@/data/session';
import { serverAddress } from '@/lib/address';
import { useLive } from '@/lib/hooks';
import { Button } from '@/ui/Button';
import { confirm, Dialog } from '@/ui/Dialog';
import { Input, Label, Problem } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { openDialog, toast } from '@/ui/overlay';
import { T } from '@/ui/Text';
import { leftHere } from './account';

function Server({ close }: { close: () => void }) {
  const own = useSession((s) => s.own);
  const base = useSession((s) => s.base);
  const trouble = useLibrary((s) => s.ownProblem);
  const [address, setAddress, typedAddress] = useLive(own?.base ?? '');
  const [token, setToken, typedToken] = useLive(own?.token ?? '');
  const [tested, setTested] = useState<{ own: OwnServer; notebooks: number } | null>(null);
  const [busy, setBusy, working] = useLive(false);
  const [problem, setProblem] = useState('');
  const changed = !own || address.trim().replace(/\/+$/, '') !== own.base || token.trim() !== own.token;

  const test = async () => {
    if (working()) return;
    const to = serverAddress(typedAddress());
    const secret = typedToken().trim();
    if ('problem' in to) return setProblem(to.problem);
    if (!secret) return setProblem('Enter an access token. Your server prints one when you run its token command.');
    if (to.base === base) return setProblem('That is the server you are signed in to already.');
    setBusy(true);
    setProblem('');
    try {
      const result = await testServer(to.base, secret);
      setAddress(result.own.base);
      setTested(result);
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (!tested || working()) return;
    setBusy(true);
    const run = async () => {
      await connectOwn(tested.own);
      close();
      toast('New notebooks will be kept on your own server.');
    };
    const left = own && !sameServer(own, tested.own) ? await leftHere('own') : '';
    if (!left) return run();
    setBusy(false);
    confirm({
      title: 'Change servers anyway?',
      body: `Changes to ${left} have not reached your old server yet. Changing removes them from this device for good.`,
      action: 'Change',
      danger: true,
      run,
    });
  };

  const disconnect = async () => {
    if (working()) return;
    setBusy(true);
    const left = await leftHere('own');
    setBusy(false);
    confirm({
      title: left ? 'Disconnect anyway?' : 'Disconnect your server?',
      body: left
        ? `Changes to ${left} have not reached your server yet. Disconnecting removes them from this device for good.`
        : 'Its notebooks stay there and leave this shelf until you connect again. New notebooks go to the My Daily Frog cloud.',
      action: 'Disconnect',
      danger: Boolean(left),
      run: async () => {
        await disconnectOwn();
        close();
      },
    });
  };

  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setTested(null);
    setProblem('');
  };

  return (
    <Dialog
      title="Connect your server"
      onClose={close}
      footer={
        <>
          {own && !changed ? (
            <Button label="Disconnect" disabled={busy} onPress={disconnect} />
          ) : (
            <Button label="Cancel" onPress={close} />
          )}
          {tested && changed ? (
            <Button kind="primary" label="Use this server" busy={busy} onPress={connect} style={{ minWidth: 192 }} />
          ) : (
            <Button kind="primary" label="Test connection" busy={busy} onPress={test} style={{ minWidth: 192 }} />
          )}
        </>
      }>
      <Label>Project URL</Label>
      <Input name="Project URL" placeholder="https://frog.example.com" value={address} onChangeText={edit(setAddress)} autoCapitalize="none" autoCorrect={false} keyboardType="url" textContentType="URL" />
      <Label style={{ marginTop: 26 }}>Access token</Label>
      <Input name="Access token" placeholder="Paste it from your server" value={token} onChangeText={edit(setToken)} autoCapitalize="none" autoCorrect={false} secureTextEntry autoComplete="off" onSubmitEditing={test} />
      <Problem>{problem || (own && !changed && !tested ? trouble : '')}</Problem>
      {tested ? (
        <View role="status" style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 14 }}>
          <Icon name="check" size={20} color="#3d8a2c" weight={2.2} />
          <T size={15} line={21} style={{ flex: 1 }}>
            Connected as {tested.own.email}. {tested.notebooks === 1 ? '1 notebook is' : `${tested.notebooks} notebooks are`} already there.
          </T>
        </View>
      ) : null}
      <View style={{ backgroundColor: colors.cream, borderRadius: 13, padding: 16, marginTop: 26, gap: 6 }}>
        <T bold line={23}>
          New notebooks and uploads will use this project.
        </T>
        <T size={15} line={22} color={colors.muted}>
          Existing notebooks stay in their current location. The project has to run the My Daily Frog server, which you can host yourself.
        </T>
      </View>
    </Dialog>
  );
}

export function connectServer(): void {
  openDialog((close) => <Server close={close} />);
}
