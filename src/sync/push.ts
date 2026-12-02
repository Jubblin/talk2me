/**
 * Push alerts on carers' iOS and Android devices, through Expo's push
 * service (which hands them to Apple and Google).
 *
 * Needs a development or store build (not Expo Go) with an EAS project id in
 * app.json (`extra.eas.projectId`), plus APNs and FCM credentials set up in
 * EAS. See docs/BACKEND.md.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

export type PushResult = 'enabled' | 'denied' | 'unsupported' | 'not-configured';

export const TAP_CHANNEL = 'taps';

let handlerSet = false;

/** In the foreground the app shows its own alert banner, so the system one is skipped. */
export function setUpNotificationHandling() {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function projectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId
  );
}

export async function enablePush(sb: SupabaseClient, deviceId: string): Promise<PushResult> {
  if (!Device.isDevice) return 'unsupported';
  const id = projectId();
  if (!id) return 'not-configured';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(TAP_CHANNEL, {
      name: 'What people say',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'denied';
  const token = (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
  const { error } = await sb.from('push_tokens').upsert(
    {
      token,
      device_id: deviceId,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'token' },
  );
  if (error) throw error;
  return 'enabled';
}

/** Stop alerts on this device (sign-out, or switching it to a talking device). */
export async function disablePush(sb: SupabaseClient, deviceId: string): Promise<void> {
  await sb.from('push_tokens').delete().eq('device_id', deviceId);
}

/** Call `onOpen` with the person id when a carer taps an alert. Returns an unsubscribe. */
export function onAlertOpened(onOpen: (personId: string | null) => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const data = r.notification.request.content.data as { personId?: string } | undefined;
    onOpen(data?.personId ?? null);
  });
  return () => sub.remove();
}
