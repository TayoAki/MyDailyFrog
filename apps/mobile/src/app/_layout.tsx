import '@/lib/setup';
import { colors } from '@frog/core';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { startLibrary, useLibrary } from '@/data/library';
import { startSession, useSession } from '@/data/session';
import { FONTS } from '@/lib/fonts';
import { startNotifications } from '@/lib/notifications';
import { startReminders } from '@/lib/reminders';
import { Overlays, Screens } from '@/ui/Overlays';

void SplashScreen.preventAutoHideAsync();

let started = false;
async function start(): Promise<void> {
  if (started) return;
  started = true;
  await startLibrary();
  startNotifications();
  startReminders();
  await startSession();
}

export default function Root() {
  const [fonts, fontError] = useFonts(FONTS);
  const starting = useSession((s) => s.phase === 'starting');
  useEffect(() => void start(), []);
  const ready = (fonts || fontError !== null) && !starting;
  // The notebooks are on the shelf when it comes into view.
  const opened = useLibrary((s) => s.opened);
  const complete = useSession((s) => s.phase === 'out') || opened;
  useEffect(() => {
    if (ready && complete) void SplashScreen.hideAsync();
  }, [ready, complete]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.shelf }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <Screens>
          <Stack screenOptions={{ headerShown: false, title: 'My Daily Frog', contentStyle: { backgroundColor: colors.shelf } }}>
            {/* Swiping from the edge would leave the notebook in the middle of a line. */}
            <Stack.Screen name="n/[id]" options={{ gestureEnabled: false }} />
            {/* Next to the shelf rather than on top of it. */}
            <Stack.Screen name="plan" options={{ animation: 'none' }} />
            <Stack.Screen name="s/[token]" options={{ gestureEnabled: false }} />
          </Stack>
        </Screens>
        <Overlays />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
