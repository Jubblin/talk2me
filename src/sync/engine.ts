/**
 * Two-way sync between the on-device SQLite store and the backend.
 *
 * The device always works from its local copy, so the app keeps working
 * offline. A sync run:
 *   1. pushes rows changed here (people, boards, symbols; photos first),
 *   2. pushes new taps (and asks the server to alert carers about live ones),
 *   3. reconciles which people this account cares for: does a full pull for
 *      newly linked people and removes people it no longer has access to,
 *   4. pulls everything changed on the server since the last run,
 *   5. downloads photos that arrived from other devices.
 *
 * Conflicts are last-writer-wins on updated_at (the device clock at the
 * time of the edit). Each step is idempotent, so a run cut short by a lost
 * connection is simply finished by the next one.
 */
import type { Db, SqlValue } from '../db/types';
import type { Store, SyncTable } from '../data/store';
import { newId, now, type Clock, type IdFactory } from '../lib/ids';
import { createLock } from './lock';
import {
  boardToRemote,
  isPhoto,
  personToRemote,
  STORAGE_PREFIX,
  symbolToRemote,
  tapToRemote,
  type Row,
} from './mapping';
import type {
  Cursor,
  ImageIo,
  PulledTap,
  RemoteApi,
  RemoteBoard,
  RemotePerson,
  RemoteRowByTable,
  RemoteSymbol,
  ServerStamp,
  SyncedTable,
  SyncReport,
} from './types';

/** Re-read this much before the last cursor, so slow concurrent writes are not missed. */
export const PULL_OVERLAP_MS = 2 * 60 * 1000;
/** Tap history pulled when a person is first linked to this device. */
export const TAP_HISTORY_MS = 30 * 24 * 60 * 60 * 1000;
/** Taps younger than this trigger carer alerts when pushed. */
export const LIVE_TAP_MS = 2 * 60 * 1000;
const PAGE = 500;
/** Sorts before every UUID; used as the id half of a rewound cursor. */
const NIL_ID = '00000000-0000-0000-0000-000000000000';
const IMAGES_PER_RUN = 40;

const TABLES: SyncedTable[] = ['people', 'boards', 'symbols'];
const LOCAL_TABLE: Record<SyncedTable, SyncTable> = {
  people: 'users',
  boards: 'boards',
  symbols: 'symbols',
};

const K = {
  account: 'sync:account',
  known: 'sync:people',
  cursor: (t: string) => `sync:cursor:${t}`,
  lastOk: 'sync:last_ok',
};

/** Whether this device can start syncing for an account, or the carer must choose first. */
export type AdoptState =
  | { kind: 'ready' }
  /** Never synced: there are people on this device that are not uploaded yet. */
  | { kind: 'first'; localPeople: number }
  /** The data here belongs to a different account and must be removed first. */
  | { kind: 'other-account' };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class SyncEngine {
  private readonly lock = createLock();
  private readonly tapLock = createLock();

  constructor(
    private readonly db: Db,
    private readonly store: Store,
    private readonly remote: RemoteApi,
    private readonly images: ImageIo,
    private readonly clock: Clock = now,
    private readonly id: IdFactory = newId,
  ) {}

  // Account ownership of the local data

  async adoptState(accountId: string): Promise<AdoptState> {
    const owner = await this.store.getMeta(K.account);
    if (owner === accountId) return { kind: 'ready' };
    if (owner) return { kind: 'other-account' };
    const localPeople = await this.unsyncedPeopleCount();
    return localPeople > 0 ? { kind: 'first', localPeople } : { kind: 'ready' };
  }

  /**
   * Link this device's data to an account. With `keepLocal`, people already
   * on the device are uploaded to the account; otherwise they are removed.
   */
  async adopt(accountId: string, keepLocal: boolean): Promise<void> {
    await this.lock(async () => {
      const owner = await this.store.getMeta(K.account);
      if (!keepLocal || (owner && owner !== accountId)) await this.wipe();
      await this.store.setMeta(K.account, accountId);
    });
  }

  /** Remove everything this device holds for the account (used on sign-out). */
  async forget(): Promise<void> {
    await this.lock(() => this.wipe());
  }

  async isAdopted(accountId: string): Promise<boolean> {
    return (await this.store.getMeta(K.account)) === accountId;
  }

  async lastSyncedAt(): Promise<number | null> {
    const v = await this.store.getMeta(K.lastOk);
    return v ? Number(v) : null;
  }

  // Sync

  /** A full run. Never throws: problems are listed in the report. */
  sync(): Promise<SyncReport> {
    return this.lock(async () => {
      const report: SyncReport = { pushed: 0, pulled: 0, taps: 0, images: 0, errors: [] };
      const account = await this.remote.accountId();
      if (!account || !(await this.isAdopted(account))) {
        report.errors.push('not-ready');
        return report;
      }
      const step = async (name: string, fn: () => Promise<void>) => {
        try {
          await fn();
        } catch (e) {
          report.errors.push(`${name}: ${errorText(e)}`);
        }
      };
      await step('push', async () => {
        report.pushed = await this.pushAll(report);
      });
      await step('taps', async () => {
        report.taps = await this.tapLock(() => this.pushTapsInner(report));
      });
      await step('pull', async () => {
        report.pulled = await this.pullAll(report);
      });
      await step('images', async () => {
        report.images = await this.downloadImages(report);
      });
      if (report.errors.length === 0) await this.store.setMeta(K.lastOk, String(this.clock()));
      return report;
    });
  }

  /** Fast path after a press: upload new taps and alert carers. */
  pushTaps(): Promise<number> {
    return this.tapLock(async () => {
      const report: SyncReport = { pushed: 0, pulled: 0, taps: 0, images: 0, errors: [] };
      const account = await this.remote.accountId();
      if (!account || !(await this.isAdopted(account))) return 0;
      return this.pushTapsInner(report);
    });
  }

  /** Store a tap that arrived live (realtime) so dashboards and history include it. */
  async applyLiveTap(tap: PulledTap): Promise<void> {
    await this.insertPulledTaps([tap]);
  }

  // Push

  private async pushAll(report: SyncReport): Promise<number> {
    let n = 0;
    // People first, then boards, then symbols, so references exist on the server.
    const people = await this.db.all<Row>(
      `SELECT * FROM users WHERE dirty = 1 AND role = 'communicator' ORDER BY updated_at`,
    );
    n += await this.pushRows('people', people, people.map(personToRemote), report);

    const boards = await this.db.all<Row>(
      `SELECT b.* FROM boards b JOIN users u ON u.id = b.owner_user_id
       WHERE b.dirty = 1 AND u.role = 'communicator' ORDER BY b.updated_at`,
    );
    n += await this.pushRows('boards', boards, boards.map(boardToRemote), report);

    const symbols = await this.db.all<Row>(
      `SELECT s.*, b.owner_user_id AS person_id FROM symbols s JOIN boards b ON b.id = s.board_id
       JOIN users u ON u.id = b.owner_user_id
       WHERE s.dirty = 1 AND u.role = 'communicator' ORDER BY s.updated_at`,
    );
    const ready: Row[] = [];
    const remote: RemoteSymbol[] = [];
    for (const s of symbols) {
      try {
        remote.push(symbolToRemote(s, await this.remoteImageRef(s)));
        ready.push(s);
      } catch (e) {
        // Photo upload failed (often offline): leave the symbol dirty for next time.
        report.errors.push(`photo ${s.id}: ${errorText(e)}`);
      }
    }
    n += await this.pushRows('symbols', ready, remote, report);
    return n;
  }

  /** The image_ref to send: pictogram ids as-is; photos uploaded once and sent as storage paths. */
  private async remoteImageRef(s: Row): Promise<string | null> {
    const ref = (s.image_ref as string | null) ?? null;
    if (!ref || !isPhoto(s.image_source)) return ref;
    if (ref.startsWith(STORAGE_PREFIX)) return ref;
    if (s.image_remote) return STORAGE_PREFIX + (s.image_remote as string);
    const path = `${s.person_id as string}/${this.id()}.jpg`;
    await this.remote.uploadImage(path, await this.images.read(ref));
    await this.db.run('UPDATE symbols SET image_remote = ? WHERE id = ? AND image_ref = ?', [
      path,
      s.id as string,
      ref,
    ]);
    return STORAGE_PREFIX + path;
  }

  private async pushRows<T extends SyncedTable>(
    table: T,
    local: Row[],
    rows: RemoteRowByTable[T][],
    report: SyncReport,
  ): Promise<number> {
    if (rows.length === 0) return 0;
    const pushedAt = new Map(local.map((r) => [r.id as string, r.updated_at as number]));
    let acks;
    try {
      acks = await this.remote.upsert(table, rows);
    } catch (e) {
      // One bad row should not hold back the rest: retry one at a time.
      acks = [];
      for (const row of rows) {
        try {
          acks.push(...(await this.remote.upsert(table, [row])));
        } catch (rowError) {
          report.errors.push(`${table} ${row.id}: ${errorText(rowError)}`);
        }
      }
      if (acks.length === 0 && rows.length > 1) report.errors.push(`${table}: ${errorText(e)}`);
    }
    for (const ack of acks) {
      const at = pushedAt.get(ack.id);
      if (at !== undefined)
        await this.store.markSynced(LOCAL_TABLE[table], ack.id, ack.version, at);
    }
    // Rows the server skipped stay dirty; the pull brings the newer server copy.
    return acks.length;
  }

  private async pushTapsInner(report: SyncReport): Promise<number> {
    let total = 0;
    for (;;) {
      const taps = await this.store.unsyncedTaps(PAGE);
      // Only communicators' taps go to the server.
      const people = new Set(
        (
          await this.db.all<{ id: string }>(
            `SELECT id FROM users WHERE role = 'communicator' AND server_version IS NOT NULL`,
          )
        ).map((r) => r.id),
      );
      const sendable = taps.filter((t) => people.has(t.userId));
      if (sendable.length === 0) break;
      const sent: string[] = [];
      try {
        await this.remote.insertTaps(sendable.map(tapToRemote));
        sent.push(...sendable.map((t) => t.id));
      } catch {
        for (const t of sendable) {
          try {
            await this.remote.insertTaps([tapToRemote(t)]);
            sent.push(t.id);
          } catch (e) {
            report.errors.push(`tap ${t.id}: ${errorText(e)}`);
          }
        }
      }
      await this.store.markTapsSynced(sent);
      total += sent.length;
      const cutoff = this.clock() - LIVE_TAP_MS;
      const live = sendable.filter((t) => t.occurredAt >= cutoff && sent.includes(t.id));
      if (live.length) {
        try {
          await this.remote.notifyTaps(live.map((t) => t.id));
        } catch (e) {
          // Alerts are best effort; carers still see the tap in the app.
          report.errors.push(`notify: ${errorText(e)}`);
        }
      }
      if (sent.length < sendable.length || taps.length < PAGE) break;
    }
    return total;
  }

  // Pull

  private async pullAll(report: SyncReport): Promise<number> {
    let n = 0;
    const memberships = await this.remote.memberships();
    const linked = new Set(memberships.map((m) => m.personId));
    const firstRun = (await this.store.getMeta(K.cursor('people'))) === null;
    const known = new Set<string>(JSON.parse((await this.store.getMeta(K.known)) ?? '[]'));

    // People this account no longer cares for: remove them from the device.
    const local = await this.db.all<{ id: string }>(
      `SELECT id FROM users WHERE role = 'communicator' AND server_version IS NOT NULL`,
    );
    for (const { id } of local) {
      if (!linked.has(id)) {
        await this.removePersonLocally(id);
        known.delete(id);
      }
    }

    // Newly linked people: their older rows are before our cursors, so pull them in full.
    if (!firstRun) {
      for (const personId of linked) {
        if (known.has(personId)) continue;
        for (const table of TABLES) n += await this.pullTable(table, report, personId);
        await this.pullTaps(personId);
        known.add(personId);
      }
    }

    for (const table of TABLES) n += await this.pullTable(table, report);
    await this.pullTaps();
    for (const personId of linked) known.add(personId);
    await this.store.setMeta(K.known, JSON.stringify([...known]));
    return n;
  }

  private async pullTable(table: SyncedTable, report: SyncReport, personId?: string) {
    // A per-person catch-up reads from the start and leaves the shared cursor alone.
    const saved = personId ? null : await this.getCursor(table);
    let after = saved ? this.withOverlap(saved) : null;
    let n = 0;
    for (;;) {
      const rows = await this.remote.changes(table, after, PAGE, personId);
      for (const row of rows) {
        try {
          if (await this.applyRow(table, row)) n++;
        } catch (e) {
          report.errors.push(`apply ${table} ${row.id}: ${errorText(e)}`);
        }
      }
      const last = rows[rows.length - 1];
      if (!last) break;
      after = { at: last.server_updated_at, id: last.id };
      if (!personId) await this.setCursor(table, after);
      if (rows.length < PAGE) break;
    }
    return n;
  }

  private async pullTaps(personId?: string) {
    const saved = personId ? null : await this.getCursor('taps');
    let after = saved ? this.withOverlap(saved) : null;
    const sinceMs = after ? undefined : this.clock() - TAP_HISTORY_MS;
    for (;;) {
      const rows = await this.remote.tapChanges(after, PAGE, { personId, sinceMs });
      await this.insertPulledTaps(rows);
      const last = rows[rows.length - 1];
      if (!last) break;
      after = { at: last.received_at, id: last.id };
      if (!personId) await this.setCursor('taps', after);
      if (rows.length < PAGE) break;
    }
  }

  private async insertPulledTaps(rows: PulledTap[]) {
    if (rows.length === 0) return;
    const t = this.clock();
    await this.db.transaction(async () => {
      for (const r of rows) {
        await this.db.run(
          `INSERT OR IGNORE INTO tap_events
             (id, user_id, symbol_id, board_id, spoken_text, action, occurred_at, device_id, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            r.id,
            r.person_id,
            r.symbol_id,
            r.board_id,
            r.spoken_text,
            r.action,
            r.occurred_at,
            r.device_id,
            t,
          ],
        );
      }
    });
  }

  /**
   * Apply one server row. Skips it if this device already has that version,
   * or holds an unpushed edit that is newer. Returns true if it was applied.
   */
  private async applyRow<T extends SyncedTable>(
    table: T,
    row: RemoteRowByTable[T] & ServerStamp,
  ): Promise<boolean> {
    const localTable = LOCAL_TABLE[table];
    const local = await this.db.first<Row>(
      `SELECT dirty, updated_at, server_version${table === 'symbols' ? ', image_ref, image_remote' : ''}
       FROM ${localTable} WHERE id = ?`,
      [row.id],
    );
    if (local) {
      if (local.dirty === 1 && (local.updated_at as number) > row.updated_at) return false;
      if (local.dirty !== 1 && ((local.server_version as number | null) ?? -1) >= row.version)
        return false;
    }
    const common: SqlValue[] = [row.created_at, row.updated_at, row.deleted_at, row.version];
    if (table === 'people') {
      const p = row as unknown as RemotePerson;
      await this.db.run(
        `INSERT INTO users (id, display_name, role, home_board_id, settings_json,
           created_at, updated_at, deleted_at, server_version, dirty)
         VALUES (?, ?, 'communicator', ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name,
           home_board_id = excluded.home_board_id, settings_json = excluded.settings_json,
           updated_at = excluded.updated_at, deleted_at = excluded.deleted_at,
           server_version = excluded.server_version, dirty = 0`,
        [p.id, p.display_name, p.home_board_id, JSON.stringify(p.settings ?? {}), ...common],
      );
    } else if (table === 'boards') {
      const b = row as unknown as RemoteBoard;
      await this.db.run(
        `INSERT INTO boards (id, owner_user_id, name, columns, grid_rows, spacing, sort_order,
           created_at, updated_at, deleted_at, server_version, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, columns = excluded.columns,
           grid_rows = excluded.grid_rows, spacing = excluded.spacing,
           sort_order = excluded.sort_order, updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at, server_version = excluded.server_version, dirty = 0`,
        [
          b.id,
          b.person_id,
          b.name,
          b.columns,
          b.grid_rows ?? null,
          b.spacing ?? 'medium',
          b.sort_order,
          ...common,
        ],
      );
    } else {
      const s = row as unknown as RemoteSymbol;
      // Photos: keep the local copy if it is the same upload, otherwise
      // remember the storage path and download it after the pull.
      let imageRef = s.image_ref;
      let imageRemote: string | null = null;
      if (isPhoto(s.image_source) && s.image_ref?.startsWith(STORAGE_PREFIX)) {
        imageRemote = s.image_ref.slice(STORAGE_PREFIX.length);
        if (local?.image_remote === imageRemote && local.image_ref) {
          imageRef = local.image_ref as string;
        }
      }
      await this.db.run(
        `INSERT INTO symbols (id, board_id, label, speech_text, image_source, image_ref, image_remote,
           image_fit, action, target_board_id, target_url, position, background_color,
           created_at, updated_at, deleted_at, server_version, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET board_id = excluded.board_id, label = excluded.label,
           speech_text = excluded.speech_text, image_source = excluded.image_source,
           image_ref = excluded.image_ref, image_remote = excluded.image_remote,
           image_fit = excluded.image_fit, action = excluded.action, target_board_id = excluded.target_board_id,
           target_url = excluded.target_url, position = excluded.position,
           background_color = excluded.background_color, updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at, server_version = excluded.server_version, dirty = 0`,
        [
          s.id,
          s.board_id,
          s.label,
          s.speech_text,
          s.image_source,
          imageRef,
          imageRemote,
          s.image_fit ?? null,
          s.action,
          s.target_board_id,
          s.target_url,
          s.position,
          s.background_color,
          ...common,
        ],
      );
    }
    return true;
  }

  private async downloadImages(report: SyncReport): Promise<number> {
    const pending = await this.db.all<{ id: string; image_ref: string }>(
      `SELECT id, image_ref FROM symbols
       WHERE image_ref LIKE '${STORAGE_PREFIX}%' AND deleted_at IS NULL LIMIT ${IMAGES_PER_RUN}`,
    );
    let n = 0;
    for (const p of pending) {
      try {
        const bytes = await this.remote.downloadImage(p.image_ref.slice(STORAGE_PREFIX.length));
        const ref = await this.images.save(bytes);
        // Only if nothing changed meanwhile; does not mark the row dirty.
        await this.db.run('UPDATE symbols SET image_ref = ? WHERE id = ? AND image_ref = ?', [
          ref,
          p.id,
          p.image_ref,
        ]);
        n++;
      } catch (e) {
        report.errors.push(`download ${p.id}: ${errorText(e)}`);
      }
    }
    return n;
  }

  // Local housekeeping

  private async unsyncedPeopleCount(): Promise<number> {
    const r = await this.db.first<{ n: number }>(
      `SELECT COUNT(*) AS n FROM users
       WHERE role = 'communicator' AND server_version IS NULL AND deleted_at IS NULL`,
    );
    return r?.n ?? 0;
  }

  private async removePersonLocally(personId: string) {
    await this.db.transaction(async () => {
      await this.db.run('DELETE FROM tap_events WHERE user_id = ?', [personId]);
      await this.db.run(
        'DELETE FROM symbols WHERE board_id IN (SELECT id FROM boards WHERE owner_user_id = ?)',
        [personId],
      );
      await this.db.run('DELETE FROM boards WHERE owner_user_id = ?', [personId]);
      await this.db.run('DELETE FROM users WHERE id = ?', [personId]);
    });
  }

  private async wipe() {
    await this.db.transaction(async () => {
      for (const table of ['tap_events', 'symbols', 'boards', 'users']) {
        await this.db.run(`DELETE FROM ${table}`);
      }
      await this.db.run(`DELETE FROM meta WHERE key LIKE 'sync:%' OR key = 'active_user_id'`);
    });
  }

  private async getCursor(name: string): Promise<Cursor | null> {
    const v = await this.store.getMeta(K.cursor(name));
    return v ? (JSON.parse(v) as Cursor) : null;
  }

  private setCursor(name: string, c: Cursor) {
    return this.store.setMeta(K.cursor(name), JSON.stringify(c));
  }

  private withOverlap(c: Cursor): Cursor {
    const ms = Date.parse(c.at);
    return Number.isNaN(ms) ? c : { at: new Date(ms - PULL_OVERLAP_MS).toISOString(), id: NIL_ID };
  }
}
