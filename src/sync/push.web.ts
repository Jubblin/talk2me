/**
 * The PWA gets live alerts in the app while it is open (realtime). Web push
 * for a closed browser tab needs a service worker and VAPID keys; it is a
 * planned follow-up (see docs/RISKS.md, R4).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type PushResult = 'enabled' | 'denied' | 'unsupported' | 'not-configured';

export const TAP_CHANNEL = 'taps';

export function setUpNotificationHandling() {}

export async function enablePush(_sb: SupabaseClient, _deviceId: string): Promise<PushResult> {
  return 'unsupported';
}

export async function disablePush(_sb: SupabaseClient, _deviceId: string): Promise<void> {}

export function onAlertOpened(_onOpen: (personId: string | null) => void): () => void {
  return () => {};
}
