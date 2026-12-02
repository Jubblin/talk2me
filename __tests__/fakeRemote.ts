/**
 * In-memory stand-in for the Supabase backend, with the same rules the SQL
 * migration enforces: membership-based access, a new version per accepted
 * write, last-writer-wins on updated_at, and append-only taps.
 */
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
} from '../src/sync/types';

type AnyRow = RemoteRowByTable[SyncedTable] & ServerStamp;

export class FakeServer {
  tables: Record<SyncedTable, Map<string, AnyRow>> = {
    people: new Map(),
    boards: new Map(),
    symbols: new Map(),
  };
  members = new Map<string, Map<string, 'admin' | 'carer'>>();
  taps = new Map<string, PulledTap & { account_id: string }>();
  files = new Map<string, Uint8Array>();
  notified: string[] = [];
  uploads = 0;
  downloads = 0;
  private version = 0;
  private tick = 0;
  /** When true every call fails, as if the device were offline. */
  offline = false;

  /** Monotonic server timestamps. */
  stamp(): string {
    // Ten minutes apart, well beyond the pull overlap, so cursors really matter.
    return new Date(Date.UTC(2026, 11, 2) + ++this.tick * 600_000).toISOString();
  }

  nextVersion() {
    return ++this.version;
  }

  isMember(personId: string, account: string) {
    return this.members.get(personId)?.has(account) ?? false;
  }

  addMember(personId: string, account: string, role: 'admin' | 'carer' = 'carer') {
    if (!this.members.has(personId)) this.members.set(personId, new Map());
    this.members.get(personId)!.set(account, role);
  }

  removeMember(personId: string, account: string) {
    this.members.get(personId)?.delete(account);
  }

  client(account: string | null): FakeRemote {
    return new FakeRemote(this, account);
  }
}

const after = (at: string, id: string, c: Cursor | null) =>
  !c || at > c.at || (at === c.at && id > c.id);

export class FakeRemote implements RemoteApi {
  constructor(
    private readonly server: FakeServer,
    public account: string | null,
  ) {}

  private check() {
    if (this.server.offline) throw new Error('Network request failed');
    if (!this.account) throw new Error('not signed in');
    return this.account;
  }

  async accountId() {
    return this.account;
  }

  async upsert<T extends SyncedTable>(table: T, rows: RemoteRowByTable[T][]): Promise<Ack[]> {
    const me = this.check();
    const s = this.server;
    // Validate the whole batch first, like a single SQL statement would.
    for (const row of rows) {
      const personId = table === 'people' ? row.id : (row as { person_id: string }).person_id;
      const exists = s.tables.people.has(personId);
      if (table === 'people' && !exists) continue; // insert: caller becomes admin
      if (!s.isMember(personId, me)) throw new Error('new row violates row-level security policy');
    }
    const acks: Ack[] = [];
    for (const row of rows) {
      const existing = s.tables[table].get(row.id);
      if (existing && row.updated_at < existing.updated_at) continue;
      const stored = {
        ...row,
        created_at: existing?.created_at ?? row.created_at,
        version: s.nextVersion(),
        server_updated_at: s.stamp(),
      } as AnyRow;
      s.tables[table].set(row.id, stored);
      if (table === 'people' && !existing) s.addMember(row.id, me, 'admin');
      acks.push({ id: row.id, version: stored.version, updated_at: row.updated_at });
    }
    return acks;
  }

  async changes<T extends SyncedTable>(
    table: T,
    cursor: Cursor | null,
    limit: number,
    personId?: string,
  ) {
    const me = this.check();
    const s = this.server;
    return [...s.tables[table].values()]
      .filter((r) => {
        const pid = table === 'people' ? r.id : (r as { person_id: string }).person_id;
        return (
          s.isMember(pid, me) &&
          (!personId || pid === personId) &&
          after(r.server_updated_at, r.id, cursor)
        );
      })
      .sort((a, b) =>
        a.server_updated_at === b.server_updated_at
          ? a.id.localeCompare(b.id)
          : a.server_updated_at.localeCompare(b.server_updated_at),
      )
      .slice(0, limit)
      .map((r) => ({ ...r })) as unknown as (RemoteRowByTable[T] & ServerStamp)[];
  }

  async insertTaps(rows: RemoteTap[]) {
    const me = this.check();
    for (const r of rows) {
      if (!this.server.isMember(r.person_id, me))
        throw new Error('new row violates row-level security policy');
    }
    for (const r of rows) {
      if (this.server.taps.has(r.id)) continue;
      this.server.taps.set(r.id, { ...r, received_at: this.server.stamp(), account_id: me });
    }
  }

  async tapChanges(
    cursor: Cursor | null,
    limit: number,
    opts: { personId?: string; sinceMs?: number } = {},
  ) {
    const me = this.check();
    return [...this.server.taps.values()]
      .filter(
        (t) =>
          this.server.isMember(t.person_id, me) &&
          (!opts.personId || t.person_id === opts.personId) &&
          (opts.sinceMs === undefined || t.occurred_at >= opts.sinceMs) &&
          after(t.received_at, t.id, cursor),
      )
      .sort((a, b) => a.received_at.localeCompare(b.received_at) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map(({ account_id: _a, ...t }) => t);
  }

  async memberships(): Promise<Membership[]> {
    const me = this.check();
    const out: Membership[] = [];
    for (const [personId, m] of this.server.members) {
      const role = m.get(me);
      if (role) out.push({ personId, role });
    }
    return out;
  }

  async uploadImage(path: string, bytes: Uint8Array) {
    const me = this.check();
    if (!this.server.isMember(path.split('/')[0]!, me)) throw new Error('storage: not allowed');
    this.server.uploads++;
    this.server.files.set(path, bytes);
  }

  async downloadImage(path: string) {
    const me = this.check();
    const file = this.server.files.get(path);
    if (!file || !this.server.isMember(path.split('/')[0]!, me))
      throw new Error('Object not found');
    this.server.downloads++;
    return file;
  }

  async notifyTaps(ids: string[]) {
    this.check();
    this.server.notified.push(...ids);
  }
}

/** Photo files kept in memory: refs are `mem:<n>`. */
export function memoryImages() {
  const files = new Map<string, Uint8Array>();
  let n = 0;
  return {
    files,
    io: {
      async read(ref: string) {
        const f = files.get(ref);
        if (!f) throw new Error(`no file ${ref}`);
        return f;
      },
      async save(bytes: Uint8Array) {
        const ref = `mem:${++n}`;
        files.set(ref, bytes);
        return ref;
      },
    },
  };
}
