import { colors } from '@frog/core';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { finishGoogleInBrowser } from '@/data/google';
import { Spinner } from '@/ui/Button';
import { complain } from '@/ui/overlay';

/** Google sends a browser back here. Phones finish signing in inside the app and only pass through. */
export default function Callback() {
  useEffect(() => {
    if (Platform.OS !== 'web') {
      router.replace('/');
      return;
    }
    finishGoogleInBrowser().then(
      (back) => router.replace(back as Href),
      (error: unknown) => {
        complain(error);
        router.replace('/');
      },
    );
  }, []);
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.shelf }}>
      <Spinner label="Signing you in…" />
    </View>
  );
}
