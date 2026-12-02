import type { Db, SqlValue } from '../db/types';
import type {
  Board,
  BoardSymbol,
  SyncFields,
  TapEvent,
  TileSpacing,
  User,
  UserRole,
} from './models';
import { clampColumns, clampRows, isSpacing } from '../lib/gridLayout';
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
  rows: (r.grid_rows as number | null) ?? null,
  spacing: isSpacing(r.spacing) ? r.spacing : 'medium',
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
  imageFit: r.image_fit === 'cover' || r.image_fit === 'contain' ? r.image_fit : null,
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

/** Fields a carer can change on a symbol. */
export type SymbolPatch = Partial<Omit<NewSymbol, 'boardId'>>;

const symbolColumns: Record<keyof SymbolPatch, string> = {
  label: 'label',
  speechText: 'speech_text',
  imageSource: 'image_source',
  imageRef: 'image_ref',
  imageFit: 'image_fit',
  action: 'action',
  targetBoardId: 'target_board_id',
  targetUrl: 'target_url',
  position: 'position',
  backgroundColor: 'background_color',
};

export interface SymbolUsage {
  symbolId: string;
  spokenText: string;
  count: number;
  lastAt: number;
}

export interface NewSymbol {
  boardId: string;
  label: string;
  speechText?: string | null;
  imageSource?: BoardSymbol['imageSource'];
  imageRef?: string | null;
  imageFit?: BoardSymbol['imageFit'];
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
    if (this.cachedDeviceId) return this.cachedDeviceId;
    let value = await this.getMeta('device_id');
    if (!value) {
      value = this.id();
      await this.setMeta('device_id', value);
    }
    this.cachedDeviceId = value;
    return value;
  }

  private cachedDeviceId: string | null = null;

  async getMeta(key: string): Promise<string | null> {
    const row = await this.db.first<{ value: string }>('SELECT value FROM meta WHERE key = ?', [
      key,
    ]);
    return row?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.db.run(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  /** The communicator currently using this device (one device can serve several). */
  async getActiveUser(): Promise<User | null> {
    const id = await this.getMeta('active_user_id');
    const user = id ? await this.getUser(id) : null;
    if (user && !user.deletedAt) return user;
    const fallback = (await this.listUsers()).find((u) => u.role === 'communicator');
    return fallback ?? null;
  }

  async setActiveUser(userId: string): Promise<void> {
    await this.setMeta('active_user_id', userId);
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

  async updateUser(
    id: string,
    patch: { displayName?: string; settings?: Record<string, unknown> },
  ): Promise<void> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (patch.displayName !== undefined) {
      sets.push('display_name = ?');
      params.push(patch.displayName);
    }
    if (patch.settings !== undefined) {
      sets.push('settings_json = ?');
      params.push(JSON.stringify(patch.settings));
    }
    if (sets.length === 0) return;
    await this.db.run(
      `UPDATE users SET ${sets.join(', ')}, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...params, this.clock(), id],
    );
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
    rows?: number | null;
    spacing?: TileSpacing;
    sortOrder?: number;
  }): Promise<Board> {
    const id = this.id();
    const t = this.clock();
    await this.db.run(
      `INSERT INTO boards (id, owner_user_id, name, columns, grid_rows, spacing, sort_order,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.ownerUserId,
        input.name,
        clampColumns(input.columns ?? 4),
        clampRows(input.rows ?? null),
        input.spacing ?? 'medium',
        input.sortOrder ?? 0,
        t,
        t,
      ],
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

  async updateBoard(
    id: string,
    patch: { name?: string; columns?: number; rows?: number | null; spacing?: TileSpacing },
  ): Promise<void> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (patch.name !== undefined) {
      sets.push('name = ?');
      params.push(patch.name);
    }
    if (patch.columns !== undefined) {
      sets.push('columns = ?');
      params.push(clampColumns(patch.columns));
    }
    if (patch.rows !== undefined) {
      sets.push('grid_rows = ?');
      params.push(clampRows(patch.rows));
    }
    if (patch.spacing !== undefined && isSpacing(patch.spacing)) {
      sets.push('spacing = ?');
      params.push(patch.spacing);
    }
    if (sets.length === 0) return;
    await this.db.run(
      `UPDATE boards SET ${sets.join(', ')}, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...params, this.clock(), id],
    );
  }

  /**
   * Delete a board and its symbols. Symbols elsewhere that linked to it fall
   * back to plain speaking, and an owner's home board pointer is cleared.
   */
  async deleteBoard(id: string): Promise<void> {
    const t = this.clock();
    await this.db.transaction(async () => {
      await this.db.run(
        'UPDATE boards SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?',
        [t, t, id],
      );
      await this.db.run(
        `UPDATE symbols SET deleted_at = ?, updated_at = ?, dirty = 1
         WHERE board_id = ? AND deleted_at IS NULL`,
        [t, t, id],
      );
      await this.db.run(
        `UPDATE symbols SET action = 'speak', target_board_id = NULL, updated_at = ?, dirty = 1
         WHERE target_board_id = ? AND deleted_at IS NULL`,
        [t, id],
      );
      await this.db.run(
        'UPDATE users SET home_board_id = NULL, updated_at = ?, dirty = 1 WHERE home_board_id = ?',
        [t, id],
      );
    });
  }

  // Symbols

  async createSymbol(input: NewSymbol): Promise<BoardSymbol> {
    const id = this.id();
    const t = this.clock();
    await this.db.run(
      `INSERT INTO symbols (id, board_id, label, speech_text, image_source, image_ref, image_fit,
         action, target_board_id, target_url, position, background_color, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.boardId,
        input.label,
        input.speechText ?? null,
        input.imageSource ?? 'none',
        input.imageRef ?? null,
        input.imageFit ?? null,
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

  /** Append a symbol after the last one on its board. */
  async addSymbol(input: Omit<NewSymbol, 'position'>): Promise<BoardSymbol> {
    const row = await this.db.first<{ next: number }>(
      'SELECT COALESCE(MAX(position) + 1, 0) AS next FROM symbols WHERE board_id = ? AND deleted_at IS NULL',
      [input.boardId],
    );
    return this.createSymbol({ ...input, position: row?.next ?? 0 });
  }

  async updateSymbol(id: string, patch: SymbolPatch): Promise<void> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    for (const key of Object.keys(patch) as (keyof SymbolPatch)[]) {
      const value = patch[key];
      if (value === undefined) continue;
      sets.push(`${symbolColumns[key]} = ?`);
      params.push(value);
    }
    if (sets.length === 0) return;
    // A new picture needs a new upload.
    if (patch.imageRef !== undefined) sets.push('image_remote = NULL');
    await this.db.run(
      `UPDATE symbols SET ${sets.join(', ')}, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...params, this.clock(), id],
    );
  }

  /** Move a symbol one place earlier (-1) or later (+1) and renumber the board 0..n. */
  async moveSymbol(id: string, delta: -1 | 1): Promise<void> {
    const symbol = await this.getSymbol(id);
    if (!symbol) return;
    const order = (await this.listSymbols(symbol.boardId)).map((s) => s.id);
    const from = order.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= order.length) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    await this.reorderSymbols(symbol.boardId, order);
  }

  /** Persist a full ordering; only rows whose position changes are touched. */
  async reorderSymbols(boardId: string, orderedIds: string[]): Promise<void> {
    const current = new Map((await this.listSymbols(boardId)).map((s) => [s.id, s.position]));
    const t = this.clock();
    await this.db.transaction(async () => {
      for (const [position, id] of orderedIds.entries()) {
        if (!current.has(id) || current.get(id) === position) continue;
        await this.db.run(
          'UPDATE symbols SET position = ?, updated_at = ?, dirty = 1 WHERE id = ?',
          [position, t, id],
        );
      }
    });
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

  /** Most-pressed symbols for a user since a time, for the carer's activity view. */
  async symbolUsage(userId: string, since: number, limit = 20): Promise<SymbolUsage[]> {
    const rows = await this.db.all<Row>(
      `SELECT symbol_id, spoken_text, COUNT(*) AS n, MAX(occurred_at) AS last_at
       FROM tap_events WHERE user_id = ? AND occurred_at >= ?
       GROUP BY symbol_id, spoken_text ORDER BY n DESC, last_at DESC LIMIT ?`,
      [userId, since, limit],
    );
    return rows.map((r) => ({
      symbolId: r.symbol_id as string,
      spokenText: r.spoken_text as string,
      count: r.n as number,
      lastAt: r.last_at as number,
    }));
  }

  async countTaps(userId: string, since: number): Promise<number> {
    const r = await this.db.first<{ n: number }>(
      'SELECT COUNT(*) AS n FROM tap_events WHERE user_id = ? AND occurred_at >= ?',
      [userId, since],
    );
    return r?.n ?? 0;
  }

  // Sync hooks for the backend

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
