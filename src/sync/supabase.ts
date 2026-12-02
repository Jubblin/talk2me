/**
 * The Supabase client, or null when this build has no backend configured
 * (the app then works fully offline on one device, as in the MVP).
 *
 * Set in `.env` (see `.env.example`) or the EAS build environment:
 *   EXPO_PUBLIC_SUPABASE_URL  e.g. https://<project>.supabase.co
 *   EXPO_PUBLIC_SUPABASE_KEY  the project's publishable (anon) key
 * Both are safe to ship in the app: row level security protects the data.
 */
import './polyfills';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import kvStore from 'expo-sqlite/kv-store';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;

let client: SupabaseClient | null | undefined;

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  client =
    url && key
      ? createClient(url, key, {
          auth: {
            // Sessions live in SQLite (native) or the browser's SQLite store (web),
            // so a communicator's device stays signed in across restarts.
            storage: kvStore,
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: false,
          },
          realtime: { params: { eventsPerSecond: 5 } },
          global: { headers: { 'x-client-info': `talk2me/${Platform.OS}` } },
        })
      : null;
  return client;
}

export const backendConfigured = () => !!(url && key);
