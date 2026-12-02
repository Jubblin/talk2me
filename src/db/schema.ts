/**
 * Local schema, applied as ordered migrations tracked by PRAGMA user_version.
 * Never edit a released migration: append a new one.
 *
 * Sync design (used by the backend in a later phase):
 * - Every id is a client-generated UUID, so records can be created offline
 *   and merged on the server without id clashes.
 * - Editable tables carry `updated_at` (ms since epoch), `deleted_at`
 *   (soft-delete tombstone, so deletes sync too), `dirty` (1 = changed locally
 *   and not yet pushed) and `server_version` (last version acknowledged by the
 *   server, null if never synced).
 * - `tap_events` is append-only: rows are never updated, only marked synced.
 */
const syncColumns = `
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  dirty INTEGER NOT NULL DEFAULT 1,
  server_version INTEGER`;

export const migrations: readonly string[] = [
  // 1: initial schema
  `
  CREATE TABLE meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('communicator', 'carer')),
    home_board_id TEXT,
    settings_json TEXT NOT NULL DEFAULT '{}',${syncColumns}
  );

  CREATE TABLE boards (
    id TEXT PRIMARY KEY NOT NULL,
    owner_user_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    columns INTEGER NOT NULL DEFAULT 4 CHECK (columns BETWEEN 1 AND 12),
    sort_order INTEGER NOT NULL DEFAULT 0,${syncColumns}
  );
  CREATE INDEX boards_owner ON boards(owner_user_id) WHERE deleted_at IS NULL;

  CREATE TABLE symbols (
    id TEXT PRIMARY KEY NOT NULL,
    board_id TEXT NOT NULL REFERENCES boards(id),
    label TEXT NOT NULL,
    speech_text TEXT,
    image_source TEXT NOT NULL DEFAULT 'none'
      CHECK (image_source IN ('none', 'arasaac', 'camera', 'library')),
    image_ref TEXT,
    action TEXT NOT NULL DEFAULT 'speak'
      CHECK (action IN ('speak', 'navigate', 'open_url')),
    target_board_id TEXT,
    target_url TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    background_color TEXT,${syncColumns}
  );
  CREATE INDEX symbols_board ON symbols(board_id, position) WHERE deleted_at IS NULL;

  CREATE TABLE tap_events (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    symbol_id TEXT NOT NULL,
    board_id TEXT NOT NULL,
    spoken_text TEXT NOT NULL,
    action TEXT NOT NULL,
    occurred_at INTEGER NOT NULL,
    device_id TEXT NOT NULL,
    synced_at INTEGER
  );
  CREATE INDEX tap_events_unsynced ON tap_events(occurred_at) WHERE synced_at IS NULL;
  CREATE INDEX tap_events_user_time ON tap_events(user_id, occurred_at);
  `,
  // 2: backend sync. Remembers which storage upload a symbol's photo came
  // from, so a photo is uploaded once and not re-downloaded on the device
  // that took it.
  `
  ALTER TABLE symbols ADD COLUMN image_remote TEXT;
  CREATE INDEX symbols_pending_download ON symbols(image_ref) WHERE image_ref LIKE 'storage:%';
  `,
  // 3: grid layout per board, and how a picture fills its tile.
  // grid_rows NULL means the board scrolls with square tiles; a number fits that
  // many rows on screen. image_fit NULL means automatic (photos fill the
  // tile, symbols show whole).
  `
  ALTER TABLE boards ADD COLUMN grid_rows INTEGER CHECK (grid_rows BETWEEN 1 AND 12);
  ALTER TABLE boards ADD COLUMN spacing TEXT NOT NULL DEFAULT 'medium'
    CHECK (spacing IN ('small', 'medium', 'large'));
  ALTER TABLE symbols ADD COLUMN image_fit TEXT CHECK (image_fit IN ('contain', 'cover'));
  `,
];
