import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync } from 'expo-crypto';
import { newId } from '@frog/core';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { api, ApiError } from './api';
import { remote, signIn } from './session';

const PROBLEMS: Record<string, string> = {
  unverified: 'Google has not verified that email address. Use another account.',
  signups_closed: 'This server does not take new accounts.',
};

/** Only the device that started signing in knows the verifier, so a stolen code is useless. */
async function challengeFor(verifier: string): Promise<string> {
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, verifier, { encoding: CryptoEncoding.BASE64 });
  return digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function finish(url: string, verifier: string): Promise<void> {
  const params = new URL(url).searchParams;
  const error = params.get('error');
  if (error === 'cancelled') throw new ApiError('Cancelled.', 0, 'cancelled');
  const code = params.get('code');
  if (error || !code) throw new ApiError(PROBLEMS[error ?? ''] ?? 'Signing in with Google did not work. Try again.', 400, error ?? 'failed');
  const { token, user } = await api.finishGoogle(remote('cloud'), code, verifier);
  await signIn(token, user);
}

export async function signInWithGoogle(): Promise<void> {
  const verifier = newId(64);
  const redirect = Platform.OS === 'web' ? `${location.origin}/auth/callback` : Linking.createURL('auth/callback');
  const url = `${remote('cloud').base}/api/auth/google?redirect=${encodeURIComponent(redirect)}&challenge=${await challengeFor(verifier)}`;
  if (Platform.OS === 'web') {
    sessionStorage.setItem('frog.google', JSON.stringify({ verifier, back: location.pathname + location.search }));
    location.assign(url);
    // The page is about to go away. Nothing after this should run.
    await new Promise(() => {});
  }
  const result = await WebBrowser.openAuthSessionAsync(url, redirect);
  if (result.type !== 'success') throw new ApiError('Cancelled.', 0, 'cancelled');
  await finish(result.url, verifier);
}

/** In a browser, Google sends the person back to /auth/callback. Returns where they were before. */
export async function finishGoogleInBrowser(): Promise<string> {
  const saved = sessionStorage.getItem('frog.google');
  sessionStorage.removeItem('frog.google');
  if (!saved) return '/';
  const { verifier, back } = JSON.parse(saved) as { verifier: string; back: string };
  await finish(location.href, verifier);
  return back;
}
