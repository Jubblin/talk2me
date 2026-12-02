import type { Db, SqlValue } from '../db/types';
import type { Board, BoardSymbol, SyncFields, TapEvent, User, UserRole } from './models';
import { newId, now, type Clock, type IdFactory } from '../lib/ids';

type Row = Record<string, SqlValue>;

const syncFrom = (r: Row): SyncFields => ({
  createdAt: r.created_at as number,
  updatedAt: r.updated_at as number,
  deletedAt: (r.deleted_at as number | null) ?? null,
  dirty: r.dirty === 1,
  serverVersion: (r.server_version as number | null) ?? null,
});

const toUser = (r: Row): User => ({
  id: r.id as string,
  displayName: r.display_name as string,
  role: r.role as UserRole,
  homeBoardId: (r.home_board_id as string | null) ?? null,
  settings: JSON.parse((r.settings_json as string) || '{}'),
  ...syncFrom(r),
});

const toBoard = (r: Row): Board => ({
  id: r.id as string,
  ownerUserId: r.owner_user_id as string,
  name: r.name as string,
  columns: r.columns as number,
  sortOrder: r.sort_order as number,
  ...syncFrom(r),
});

const toSymbol = (r: Row): BoardSymbol => ({
  id: r.id as string,
  boardId: r.board_id as string,
  label: r.label as string,
  speechText: (r.speech_text as string | null) ?? null,
  imageSource: r.image_source as BoardSymbol['imageSource'],
  imageRef: (r.image_ref as string | null) ?? null,
  action: r.action as BoardSymbol['action'],
  targetBoardId: (r.target_board_id as string | null) ?? null,
  targetUrl: (r.target_url as string | null) ?? null,
  position: r.position as number,
  backgroundColor: (r.background_color as string | null) ?? null,
  ...syncFrom(r),
});

const toTap = (r: Row): TapEvent => ({
  id: r.id as string,
  userId: r.user_id as string,
  symbolId: r.symbol_id as string,
  boardId: r.board_id as string,
  spokenText: r.spoken_text as string,
  action: r.action as TapEvent['action'],
  occurredAt: r.occurred_at as number,
  deviceId: r.device_id as string,
  syncedAt: (r.synced_at as number | null) ?? null,
});

export type SyncTable = 'users' | 'boards' | 'symbols';

export interface NewSymbol {
  boardId: string;
  label: string;
  speechText?: string | null;
  imageSource?: BoardSymbol['imageSource'];
  imageRef?: string | null;
  action?: BoardSymbol['action'];
  targetBoardId?: string | null;
  targetUrl?: string | null;
  position?: number;
  backgroundColor?: string | null;
}

/**
 * Data access for the local store. Every write stamps `updated_at` and marks
 * the row dirty, so a future sync job can push exactly what changed.
 */
export class Store {
  constructor(
    private readonly db: Db,
    private readonly id: IdFactory = newId,
    private readonly clock: Clock = now,
  ) {}

  /** A stable id for this install, created on first use. Tags tap events. */
  async deviceId(): Promise<string> {
    const row = await this.db.first<{ value: string }>(
      "SELECT value FROM meta WHERE key = 'device_id'",
    );
    if (row) return row.value;
    const value = this.id();
    await this.db.run("INSERT INTO meta (key, value) VALUES ('device_id', ?)", [value]);
    return value;
  }

  // Users

  async createUser(input: { displayName: string; role: UserRole }): Promise<User> {
    const id = this.id();
    const t = this.clock();
    await this.db.run(
      `INSERT INTO users (id, display_name, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      [id, input.displayName, input.role, t, t],
    );
    return (await this.getUser(id))!;
  }

  async getUser(id: string): Promise<User | null> {
    const r = await this.db.first<Row>('SELECT * FROM users WHERE id = ?', [id]);
    return r ? toUser(r) : null;
  }

  async listUsers(): Promise<User[]> {
    const rows = await this.db.all<Row>(
      'SELECT * FROM users WHERE deleted_at IS NULL ORDER BY display_name',
    );
    return rows.map(toUser);
  }

  async setHomeBoard(userId: string, boardId: string): Promise<void> {
    await this.db.run(
      'UPDATE users SET home_board_id = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [boardId, this.clock(), userId],
    );
  }

  // Boards

  async createBoard(input: {
    ownerUserId: string;
    name: string;
    columns?: number;
    sortOrder?: number;
  }): Promise<Board> {
    const id = this.id();
    const t = this.clock();
    await this.db.run(
      `INSERT INTO boards (id, owner_user_id, name, columns, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.ownerUserId, input.name, input.columns ?? 4, input.sortOrder ?? 0, t, t],
    );
    return (await this.getBoard(id))!;
  }

  async getBoard(id: string): Promise<Board | null> {
    const r = await this.db.first<Row>('SELECT * FROM boards WHERE id = ?', [id]);
    return r ? toBoard(r) : null;
  }

  async listBoards(ownerUserId: string): Promise<Board[]> {
    const rows = await this.db.all<Row>(
      `SELECT * FROM boards WHERE owner_user_id = ? AND deleted_at IS NULL
       ORDER BY sort_order, name`,
      [ownerUserId],
    );
    return rows.map(toBoard);
  }

  // Symbols

  async createSymbol(input: NewSymbol): Promise<BoardSymbol> {
    const id = this.id();
    const t = this.clock();
    await this.db.run(
      `INSERT INTO symbols (id, board_id, label, speech_text, image_source, image_ref, action,
         target_board_id, target_url, position, background_color, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.boardId,
        input.label,
        input.speechText ?? null,
        input.imageSource ?? 'none',
        input.imageRef ?? null,
        input.action ?? 'speak',
        input.targetBoardId ?? null,
        input.targetUrl ?? null,
        input.position ?? 0,
        input.backgroundColor ?? null,
        t,
        t,
      ],
    );
    return (await this.getSymbol(id))!;
  }

  async getSymbol(id: string): Promise<BoardSymbol | null> {
    const r = await this.db.first<Row>('SELECT * FROM symbols WHERE id = ?', [id]);
    return r ? toSymbol(r) : null;
  }

  async listSymbols(boardId: string): Promise<BoardSymbol[]> {
    const rows = await this.db.all<Row>(
      'SELECT * FROM symbols WHERE board_id = ? AND deleted_at IS NULL ORDER BY position',
      [boardId],
    );
    return rows.map(toSymbol);
  }

  /** Soft-delete so the deletion itself can sync to other devices. */
  async softDelete(table: SyncTable, id: string): Promise<void> {
    const t = this.clock();
    await this.db.run(
      `UPDATE ${table} SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
      [t, t, id],
    );
  }

  // Tap events (append-only analytics log)

  /** Record a symbol press. Cheap single insert so it never delays speech. */
  async logTap(userId: string, symbol: BoardSymbol): Promise<TapEvent> {
    const event: TapEvent = {
      id: this.id(),
      userId,
      symbolId: symbol.id,
      boardId: symbol.boardId,
      spokenText: symbol.speechText ?? symbol.label,
      action: symbol.action,
      occurredAt: this.clock(),
      deviceId: await this.deviceId(),
      syncedAt: null,
    };
    await this.db.run(
      `INSERT INTO tap_events (id, user_id, symbol_id, board_id, spoken_text, action, occurred_at, device_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        event.id,
        event.userId,
        event.symbolId,
        event.boardId,
        event.spokenText,
        event.action,
        event.occurredAt,
        event.deviceId,
      ],
    );
    return event;
  }

  async listTaps(userId: string, limit = 100): Promise<TapEvent[]> {
    const rows = await this.db.all<Row>(
      'SELECT * FROM tap_events WHERE user_id = ? ORDER BY occurred_at DESC LIMIT ?',
      [userId, limit],
    );
    return rows.map(toTap);
  }

  // Sync hooks for the later backend phase

  /** Oldest unsynced tap events first, in batches. */
  async unsyncedTaps(limit = 500): Promise<TapEvent[]> {
    const rows = await this.db.all<Row>(
      'SELECT * FROM tap_events WHERE synced_at IS NULL ORDER BY occurred_at LIMIT ?',
      [limit],
    );
    return rows.map(toTap);
  }

  async markTapsSynced(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const marks = ids.map(() => '?').join(',');
    await this.db.run(`UPDATE tap_events SET synced_at = ? WHERE id IN (${marks})`, [
      this.clock(),
      ...ids,
    ]);
  }

  /** Raw rows changed locally since the last push, including tombstones. */
  async dirtyRows(table: SyncTable): Promise<Row[]> {
    return this.db.all<Row>(`SELECT * FROM ${table} WHERE dirty = 1 ORDER BY updated_at`);
  }

  /**
   * Clear the dirty flag once the server accepts a row. The updated_at guard
   * keeps a row dirty if it was edited again while the push was in flight.
   */
  async markSynced(
    table: SyncTable,
    id: string,
    serverVersion: number,
    pushedUpdatedAt: number,
  ): Promise<void> {
    await this.db.run(
      `UPDATE ${table} SET dirty = 0, server_version = ? WHERE id = ? AND updated_at = ?`,
      [serverVersion, id, pushedUpdatedAt],
    );
  }
}
