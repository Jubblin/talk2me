/** Account, invite and carer-list calls to the backend. */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface Carer {
  accountId: string;
  displayName: string;
  role: 'admin' | 'carer';
  isMe: boolean;
}

export interface AlertPrefs {
  notify: boolean;
  notifyPreview: boolean;
}

/** Turn backend errors into sentences a carer can act on. */
export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  if (/invalid login credentials/i.test(msg)) return 'That email and password do not match.';
  if (/email not confirmed/i.test(msg))
    return 'Please confirm your email first, using the link we sent you.';
  if (/already registered/i.test(msg)) return 'There is already an account with that email.';
  if (/network|fetch/i.test(msg)) return 'Could not reach the server. Check the connection.';
  if (/password/i.test(msg) && /characters/i.test(msg))
    return 'Use a password of at least 10 characters.';
  return msg || 'Something went wrong.';
}

export async function signIn(sb: SupabaseClient, email: string, password: string) {
  const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
}

/** Returns true if the account must confirm its email before signing in. */
export async function signUp(
  sb: SupabaseClient,
  email: string,
  password: string,
  displayName: string,
): Promise<boolean> {
  const { data, error } = await sb.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { display_name: displayName.trim() } },
  });
  if (error) throw error;
  return !data.session;
}

export async function createInvite(sb: SupabaseClient, personId: string): Promise<string> {
  const { data, error } = await sb.rpc('create_invite', { p_person: personId, p_role: 'carer' });
  if (error) throw error;
  return data as string;
}

export async function acceptInvite(sb: SupabaseClient, code: string): Promise<string> {
  const { data, error } = await sb.rpc('accept_invite', { p_code: code });
  if (error) throw error;
  return data as string;
}

export async function listCarers(sb: SupabaseClient, personId: string): Promise<Carer[]> {
  const me = (await sb.auth.getSession()).data.session?.user.id;
  const { data, error } = await sb
    .from('person_members')
    .select('account_id, role')
    .eq('person_id', personId);
  if (error) throw error;
  const ids = (data ?? []).map((m) => m.account_id as string);
  const profiles = ids.length
    ? await sb.from('profiles').select('id, display_name').in('id', ids)
    : { data: [], error: null };
  if (profiles.error) throw profiles.error;
  const names = new Map((profiles.data ?? []).map((p) => [p.id, p.display_name as string]));
  return (data ?? [])
    .map((m) => ({
      accountId: m.account_id as string,
      displayName: names.get(m.account_id) || 'A carer',
      role: m.role as Carer['role'],
      isMe: m.account_id === me,
    }))
    .sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.displayName.localeCompare(b.displayName));
}

export async function removeCarer(sb: SupabaseClient, personId: string, accountId: string) {
  const { error } = await sb.rpc('remove_member', { p_person: personId, p_account: accountId });
  if (error) throw error;
}

export async function getAlertPrefs(sb: SupabaseClient, personId: string): Promise<AlertPrefs> {
  const me = (await sb.auth.getSession()).data.session?.user.id;
  const { data, error } = await sb
    .from('person_members')
    .select('notify, notify_preview')
    .eq('person_id', personId)
    .eq('account_id', me ?? '')
    .maybeSingle();
  if (error) throw error;
  return { notify: data?.notify ?? true, notifyPreview: data?.notify_preview ?? true };
}

export async function setAlertPrefs(sb: SupabaseClient, personId: string, prefs: AlertPrefs) {
  const me = (await sb.auth.getSession()).data.session?.user.id;
  const { error } = await sb
    .from('person_members')
    .update({ notify: prefs.notify, notify_preview: prefs.notifyPreview })
    .eq('person_id', personId)
    .eq('account_id', me ?? '');
  if (error) throw error;
}
