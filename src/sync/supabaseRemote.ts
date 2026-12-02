/** RemoteApi backed by Supabase (PostgREST, Storage and Edge Functions). */
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Ack,
  Cursor,
  Membership,
  PulledTap,
  RemoteApi,
  RemoteRowByTable,
  RemoteTap,
  ServerStamp,
  SyncedTable,
} from './types';

export const IMAGE_BUCKET = 'symbol-images';

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

/** PostgREST filter for "after this (timestamp, id) position", in server order. */
const afterFilter = (column: string, c: Cursor) =>
  `${column}.gt."${c.at}",and(${column}.eq."${c.at}",id.gt.${c.id})`;

export class SupabaseRemote implements RemoteApi {
  constructor(private readonly sb: SupabaseClient) {}

  async accountId(): Promise<string | null> {
    const { data } = await this.sb.auth.getSession();
    return data.session?.user.id ?? null;
  }

  async upsert<T extends SyncedTable>(table: T, rows: RemoteRowByTable[T][]): Promise<Ack[]> {
    const { data, error } = await this.sb
      .from(table)
      .upsert(rows as object[], { onConflict: 'id' })
      .select('id, version, updated_at');
    fail(`upload ${table}`, error);
    return (data ?? []) as Ack[];
  }

  async changes<T extends SyncedTable>(
    table: T,
    after: Cursor | null,
    limit: number,
    personId?: string,
  ): Promise<(RemoteRowByTable[T] & ServerStamp)[]> {
    let q = this.sb.from(table).select('*');
    if (personId) q = q.eq(table === 'people' ? 'id' : 'person_id', personId);
    if (after) q = q.or(afterFilter('server_updated_at', after));
    const { data, error } = await q
      .order('server_updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(limit);
    fail(`download ${table}`, error);
    return (data ?? []) as (RemoteRowByTable[T] & ServerStamp)[];
  }

  async insertTaps(rows: RemoteTap[]): Promise<void> {
    const { error } = await this.sb
      .from('tap_events')
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    fail('upload taps', error);
  }

  async tapChanges(
    after: Cursor | null,
    limit: number,
    opts: { personId?: string; sinceMs?: number } = {},
  ): Promise<PulledTap[]> {
    let q = this.sb
      .from('tap_events')
      .select(
        'id, person_id, symbol_id, board_id, spoken_text, action, occurred_at, device_id, received_at',
      );
    if (opts.personId) q = q.eq('person_id', opts.personId);
    if (opts.sinceMs !== undefined) q = q.gte('occurred_at', opts.sinceMs);
    if (after) q = q.or(afterFilter('received_at', after));
    const { data, error } = await q
      .order('received_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(limit);
    fail('download taps', error);
    return (data ?? []) as PulledTap[];
  }

  async memberships(): Promise<Membership[]> {
    const me = await this.accountId();
    if (!me) throw new Error('Not signed in');
    const { data, error } = await this.sb
      .from('person_members')
      .select('person_id, role')
      .eq('account_id', me);
    fail('memberships', error);
    return (data ?? []).map((r) => ({ personId: r.person_id, role: r.role }));
  }

  async uploadImage(path: string, bytes: Uint8Array): Promise<void> {
    const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const { error } = await this.sb.storage
      .from(IMAGE_BUCKET)
      .upload(path, body as ArrayBuffer, { contentType: 'image/jpeg', upsert: false });
    fail('upload photo', error);
  }

  async downloadImage(path: string): Promise<Uint8Array> {
    // A short-lived signed URL plus fetch works the same on native and web.
    const { data, error } = await this.sb.storage.from(IMAGE_BUCKET).createSignedUrl(path, 60);
    fail('photo link', error);
    const res = await fetch(data!.signedUrl);
    if (!res.ok) throw new Error(`download photo: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async notifyTaps(ids: string[]): Promise<void> {
    const { error } = await this.sb.functions.invoke('notify-carers', { body: { tapIds: ids } });
    if (error) throw new Error(`notify: ${error.message}`);
  }
}
