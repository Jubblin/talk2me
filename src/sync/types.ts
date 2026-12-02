/**
 * Shapes exchanged with the backend (see supabase/migrations) and the small
 * interface the sync engine needs from it, so the engine can be tested
 * against an in-memory fake.
 */

export type SyncedTable = 'people' | 'boards' | 'symbols';

interface RemoteSyncFields {
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

/** Fields the server sets on every accepted write. */
export interface ServerStamp {
  version: number;
  /** ISO timestamp from the server clock; pull cursors use it. */
  server_updated_at: string;
}

export interface RemotePerson extends RemoteSyncFields {
  id: string;
  display_name: string;
  home_board_id: string | null;
  settings: Record<string, unknown>;
}

export interface RemoteBoard extends RemoteSyncFields {
  id: string;
  person_id: string;
  name: string;
  columns: number;
  /** Optional so rows from a server without the layout migration still apply. */
  grid_rows?: number | null;
  spacing?: 'small' | 'medium' | 'large';
  sort_order: number;
}

export interface RemoteSymbol extends RemoteSyncFields {
  id: string;
  board_id: string;
  person_id: string;
  label: string;
  speech_text: string | null;
  image_source: 'none' | 'arasaac' | 'camera' | 'library';
  /** ARASAAC id, or `storage:<path>` for a photo in the symbol-images bucket. */
  image_ref: string | null;
  image_fit?: 'contain' | 'cover' | null;
  action: 'speak' | 'navigate' | 'open_url';
  target_board_id: string | null;
  target_url: string | null;
  position: number;
  background_color: string | null;
}

export interface RemoteRowByTable {
  people: RemotePerson;
  boards: RemoteBoard;
  symbols: RemoteSymbol;
}

export interface RemoteTap {
  id: string;
  person_id: string;
  symbol_id: string;
  board_id: string;
  spoken_text: string;
  action: 'speak' | 'navigate' | 'open_url';
  occurred_at: number;
  device_id: string;
}

export interface PulledTap extends RemoteTap {
  received_at: string;
}

/** A row the server accepted, with the version it now has. */
export interface Ack {
  id: string;
  version: number;
  updated_at: number;
}

/** Keyset position for paging through changes in server order. */
export interface Cursor {
  at: string;
  id: string;
}

export interface Membership {
  personId: string;
  role: 'admin' | 'carer';
}

export interface RemoteApi {
  /** Who is signed in, or null. */
  accountId(): Promise<string | null>;
  /**
   * Insert or update rows. Returns the rows the server accepted; a row it
   * skipped because its copy is newer is left out.
   */
  upsert<T extends SyncedTable>(table: T, rows: RemoteRowByTable[T][]): Promise<Ack[]>;
  /**
   * Rows changed after `after` (server order), at most `limit`. With
   * `personId`, only that person's rows (a full pull for a newly linked person).
   */
  changes<T extends SyncedTable>(
    table: T,
    after: Cursor | null,
    limit: number,
    personId?: string,
  ): Promise<(RemoteRowByTable[T] & ServerStamp)[]>;
  /** Insert taps, ignoring ones the server already has. */
  insertTaps(rows: RemoteTap[]): Promise<void>;
  /** Taps received after `after`, optionally for one person and only since `sinceMs`. */
  tapChanges(
    after: Cursor | null,
    limit: number,
    opts?: { personId?: string; sinceMs?: number },
  ): Promise<PulledTap[]>;
  /** People this account cares for. */
  memberships(): Promise<Membership[]>;
  uploadImage(path: string, bytes: Uint8Array): Promise<void>;
  downloadImage(path: string): Promise<Uint8Array>;
  /** Ask the server to push-alert carers about these just-pressed taps. */
  notifyTaps(ids: string[]): Promise<void>;
}

/** Reads and writes symbol photo files on this platform. */
export interface ImageIo {
  read(ref: string): Promise<Uint8Array>;
  /** Save downloaded bytes and return the local ref to store. */
  save(bytes: Uint8Array): Promise<string>;
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  taps: number;
  images: number;
  errors: string[];
}
