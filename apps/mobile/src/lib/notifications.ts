import type { Day, Id } from '@frog/core';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from '@/data/api';
import { onSession, remote, useSession } from '@/data/session';
import { openPage, openPlan, showNews } from './open';

/** Tells the server where to send news when the app is closed. Quietly does nothing where that is not set up. */
async function register(): Promise<void> {
  const projectId = (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;
  if (!projectId || useSession.getState().phase !== 'in') return;
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.registerPush(remote('cloud'), data);
    if (useSession.getState().own) await api.registerPush(remote('own'), data);
  } catch (error) {
    console.warn('Push notifications are not available:', error);
  }
}

/** Asks for permission. Only call this when the person has just asked to be notified. */
export async function allowNotifications(): Promise<boolean> {
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'News from Pip', importance: Notifications.AndroidImportance.DEFAULT });
  const { granted } = await Notifications.requestPermissionsAsync();
  if (granted) await register();
  return granted;
}

export function startNotifications(): void {
  showNews();
  // The live connection already shows the news while the app is open. Reminders come from this device alone.
  Notifications.setNotificationHandler({
    handleNotification: async ({ request }) => {
      const plan = Boolean(request.content.data?.plan);
      return { shouldShowBanner: plan, shouldShowList: true, shouldPlaySound: plan, shouldSetBadge: false };
    },
  });
  const open = (response: Notifications.NotificationResponse | null) => {
    const data = response?.notification.request.content.data as { notebookId?: Id; pageId?: Id | null; plan?: Day } | undefined;
    if (data?.notebookId) openPage(data.notebookId, data.pageId);
    else if (data?.plan) openPlan(data.plan);
  };
  Notifications.addNotificationResponseReceivedListener(open);
  onSession((event) => {
    if (event !== 'in') return;
    void Notifications.getPermissionsAsync().then(({ granted }) => (granted ? register() : undefined));
    open(Notifications.getLastNotificationResponse());
    Notifications.clearLastNotificationResponse();
  });
}
