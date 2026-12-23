import { colors } from '@frog/core';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { api, ApiError } from '@/data/api';
import { signInWithGoogle } from '@/data/google';
import { deviceName } from '@/data/library';
import { cleanBase, refreshConfig, remote, setBase, signIn, useSession } from '@/data/session';
import { useInsets } from '@/lib/insets';
import { useLayout } from '@/lib/layout';
import { Button, LinkButton } from '@/ui/Button';
import { Input, Problem } from '@/ui/Field';
import { GoogleMark } from '@/ui/Icon';
import { Pip } from '@/ui/Pip';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';

type Step = 'email' | 'code' | 'server';

const words = (error: unknown): string => (error instanceof ApiError ? (error.code === 'cancelled' ? '' : error.message) : 'Something went wrong. Try again.');

export function SignIn({ note, onSkip }: { note?: string; onSkip?: () => void }) {
  const { compact } = useLayout();
  const insets = useInsets();
  const config = useSession((s) => s.config);
  const base = useSession((s) => s.base);
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [address, setAddress] = useState(base);
  const [busy, setBusy] = useState<'google' | 'email' | 'code' | 'server' | null>(null);
  const [problem, setProblem] = useState('');
  const [reachable, setReachable] = useState(true);
  const tried = useRef('');

  useEffect(() => {
    if (config) {
      setReachable(true);
      return;
    }
    let stop = false;
    void refreshConfig().then(() => !stop && setReachable(useSession.getState().config !== null));
    return () => {
      stop = true;
    };
  }, [config, base]);

  const attempt = async (what: NonNullable<typeof busy>, run: () => Promise<void>) => {
    setBusy(what);
    setProblem('');
    try {
      await run();
    } catch (error) {
      setProblem(words(error));
    } finally {
      setBusy(null);
    }
  };

  const sendCode = () => {
    const address = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(address)) {
      setProblem('Enter your email address, for example jules@example.com.');
      return;
    }
    void attempt('email', async () => {
      const answer = await api.sendCode(remote('cloud'), address);
      setDevCode(answer.devCode ?? null);
      setCode('');
      tried.current = '';
      setStep('code');
    });
  };

  const verify = (value: string) => {
    if (value.length !== 6 || tried.current === value) return;
    tried.current = value;
    void attempt('code', async () => {
      const { token, user } = await api.verifyCode(remote('cloud'), email.trim(), value, deviceName());
      await signIn(token, user);
    });
  };

  const changeServer = () => {
    const next = cleanBase(address);
    if (!next) {
      setProblem('Enter the address of a server, for example https://frog.example.com.');
      return;
    }
    void attempt('server', async () => {
      await setBase(next);
      if (!useSession.getState().config) throw new ApiError('No My Daily Frog server answered at that address.', 0, 'offline');
      setStep('email');
    });
  };

  const width = { width: '100%', maxWidth: 392 } as const;
  return (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS !== 'web'} style={{ flex: 1, backgroundColor: compact ? colors.white : '#8ca18b' }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: '100%', maxWidth: 616, minHeight: compact ? undefined : 650, borderRadius: 26, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', paddingVertical: compact ? 0 : 44 }}>
          <Pip size={compact ? 150 : 194} />
          <T heading={1} font="serif" bold center size={compact ? 40 : 50} line={compact ? 50 : 62} style={{ marginTop: 8 }}>
            My Daily Frog
          </T>
          <T size={19} line={28} center style={{ marginTop: 10, marginBottom: 34 }}>
            {note ?? 'Sketch, write, and study with Pip.'}
          </T>

          {step === 'email' ? (
            <View style={[width, { gap: 18 }]}>
              {config?.google ? (
                <Press
                  aria-label="Continue with Google"
                  disabled={busy !== null}
                  onPress={() => attempt('google', signInWithGoogle)}
                  hover={{ backgroundColor: '#0f4030' }}
                  style={{ height: 48, borderRadius: 13, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
                    <GoogleMark size={17} />
                  </View>
                  <T bold color={colors.white} selectable={false}>
                    {busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
                  </T>
                </Press>
              ) : null}
              <Input
                name="Email address"
                placeholder="Email address"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="go"
                onSubmitEditing={sendCode}
              />
              <Button label="Continue with email" kind={config?.google ? 'plain' : 'primary'} busy={busy === 'email'} disabled={busy !== null} onPress={sendCode} />
            </View>
          ) : null}

          {step === 'code' ? (
            <View style={[width, { gap: 16 }]}>
              <T center line={24}>
                {devCode ? 'This server cannot send email yet. Your code is ' : 'We sent a 6-digit code to '}
                <T bold>{devCode ?? email.trim()}</T>.
              </T>
              <Input
                name="6-digit code"
                placeholder="6-digit code"
                value={code}
                onChangeText={(value) => {
                  const digits = value.replace(/\D/g, '').slice(0, 6);
                  setCode(digits);
                  verify(digits);
                }}
                autoFocus
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                returnKeyType="go"
                onSubmitEditing={() => {
                  tried.current = '';
                  verify(code);
                }}
                style={{ fontSize: 22, letterSpacing: 6, textAlign: 'center' }}
              />
              <Button
                label="Sign in"
                kind="primary"
                busy={busy === 'code'}
                disabled={code.length !== 6}
                onPress={() => {
                  tried.current = '';
                  verify(code);
                }}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <LinkButton label="Use another email" size={15} onPress={() => (setStep('email'), setProblem(''))} />
                <LinkButton label={busy === 'email' ? 'Sending…' : 'Send a new code'} size={15} disabled={busy !== null} onPress={sendCode} />
              </View>
            </View>
          ) : null}

          {step === 'server' ? (
            <View style={[width, { gap: 16 }]}>
              <Input name="Server address" placeholder="https://frog.example.com" value={address} onChangeText={setAddress} autoFocus autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="go" onSubmitEditing={changeServer} />
              <Button label="Use this server" kind="primary" busy={busy === 'server'} onPress={changeServer} />
              <LinkButton label="Cancel" size={15} style={{ alignSelf: 'center' }} onPress={() => (setStep('email'), setProblem(''))} />
            </View>
          ) : null}

          <View style={width}>
            <Problem>{problem}</Problem>
            {!config && !reachable && step === 'email' && !problem ? <Problem>{`The server at ${base} did not answer.`}</Problem> : null}
          </View>
          {step === 'email' && onSkip ? <LinkButton label="Not now" size={15} style={{ alignSelf: 'center', marginTop: 20 }} onPress={onSkip} /> : null}
          {step === 'email' && (Platform.OS !== 'web' || !reachable) ? <LinkButton label="Use another server" size={15} color={colors.muted} style={{ alignSelf: 'center', marginTop: 20 }} onPress={() => (setAddress(base), setProblem(''), setStep('server'))} /> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
