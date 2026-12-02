/**
 * notify-carers: send push alerts to carers when a person presses a symbol.
 *
 * The communicator's device calls this right after it uploads new taps:
 *   POST /functions/v1/notify-carers  { "tapIds": ["…"] }
 * with the signed-in user's token. The function reads the taps as that user
 * (so row level security proves they may see them), then uses the service
 * role to claim each tap once (notified_at) and look up carers' push tokens.
 * Taps older than two minutes are skipped: they are history synced after
 * being offline, not live alerts.
 *
 * Secrets: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are
 * provided by Supabase. EXPO_ACCESS_TOKEN is optional (enable "enhanced push
 * security" in Expo and set it with `supabase secrets set`).
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  buildMessages,
  chunk,
  deadTokens,
  isLive,
  type MemberRow,
  type TapRow,
  type TokenRow,
} from './messages.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const MAX_TAPS = 50;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const auth = req.headers.get('Authorization');
  if (!auth) return json(401, { error: 'Sign in first' });

  let tapIds: string[];
  try {
    const body = await req.json();
    tapIds = Array.isArray(body?.tapIds)
      ? body.tapIds.filter((x: unknown) => typeof x === 'string').slice(0, MAX_TAPS)
      : [];
  } catch {
    return json(400, { error: 'Expected JSON { tapIds: string[] }' });
  }
  if (tapIds.length === 0) return json(200, { sent: 0 });

  const url = Deno.env.get('SUPABASE_URL')!;
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // Only taps this user is allowed to see.
  const visible = await asUser
    .from('tap_events')
    .select('id, person_id, spoken_text, occurred_at, device_id')
    .in('id', tapIds);
  if (visible.error) return json(400, { error: visible.error.message });
  const now = Date.now();
  const liveIds = (visible.data as TapRow[]).filter((t) => isLive(t, now)).map((t) => t.id);
  if (liveIds.length === 0) return json(200, { sent: 0 });

  // Claim them so a retry never alerts twice.
  const claimed = await admin
    .from('tap_events')
    .update({ notified_at: new Date().toISOString() })
    .in('id', liveIds)
    .is('notified_at', null)
    .select('id, person_id, spoken_text, occurred_at, device_id');
  if (claimed.error) return json(500, { error: claimed.error.message });
  const taps = claimed.data as TapRow[];
  if (taps.length === 0) return json(200, { sent: 0 });

  const personIds = [...new Set(taps.map((t) => t.person_id))];
  const [members, people] = await Promise.all([
    admin
      .from('person_members')
      .select('person_id, account_id, notify, notify_preview')
      .in('person_id', personIds),
    admin.from('people').select('id, display_name').in('id', personIds),
  ]);
  if (members.error || people.error) return json(500, { error: 'lookup failed' });
  const accountIds = [...new Set((members.data as MemberRow[]).map((m) => m.account_id))];
  const tokens = await admin
    .from('push_tokens')
    .select('token, account_id, device_id')
    .in('account_id', accountIds);
  if (tokens.error) return json(500, { error: tokens.error.message });

  const names = Object.fromEntries(
    (people.data as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]),
  );
  const messages = buildMessages(
    taps,
    members.data as MemberRow[],
    tokens.data as TokenRow[],
    names,
  );

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const expoToken = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (expoToken) headers.Authorization = `Bearer ${expoToken}`;

  let sent = 0;
  const dead: string[] = [];
  for (const batch of chunk(messages, 100)) {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(batch),
    });
    if (!res.ok) {
      console.error('Expo push failed', res.status, await res.text());
      continue;
    }
    const { data } = await res.json();
    sent += batch.length;
    dead.push(...deadTokens(batch, Array.isArray(data) ? data : []));
  }
  if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
  return json(200, { sent });
});
