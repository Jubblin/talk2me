/** Convert between local SQLite rows and the backend's rows. */
import type { SqlValue } from '../db/types';
import type { RemoteBoard, RemotePerson, RemoteSymbol, RemoteTap } from './types';
import type { TapEvent } from '../data/models';

export type Row = Record<string, SqlValue>;

export const STORAGE_PREFIX = 'storage:';

type Cell = SqlValue | undefined;
const num = (v: Cell) => v as number;
const str = (v: Cell) => v as string;
const strOrNull = (v: Cell) => (v as string | null) ?? null;
const numOrNull = (v: Cell) => (v as number | null) ?? null;

function parseSettings(json: Cell): Record<string, unknown> {
  try {
    const v = JSON.parse((json as string) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export const personToRemote = (r: Row): RemotePerson => ({
  id: str(r.id),
  display_name: str(r.display_name),
  home_board_id: strOrNull(r.home_board_id),
  settings: parseSettings(r.settings_json),
  created_at: num(r.created_at),
  updated_at: num(r.updated_at),
  deleted_at: numOrNull(r.deleted_at),
});

export const boardToRemote = (r: Row): RemoteBoard => ({
  id: str(r.id),
  person_id: str(r.owner_user_id),
  name: str(r.name),
  columns: num(r.columns),
  grid_rows: numOrNull(r.grid_rows),
  spacing: (strOrNull(r.spacing) ?? 'medium') as RemoteBoard['spacing'],
  sort_order: num(r.sort_order),
  created_at: num(r.created_at),
  updated_at: num(r.updated_at),
  deleted_at: numOrNull(r.deleted_at),
});

/** Needs `person_id` joined from the board, and the uploaded photo path if any. */
export const symbolToRemote = (r: Row, imageRef: string | null): RemoteSymbol => ({
  id: str(r.id),
  board_id: str(r.board_id),
  person_id: str(r.person_id),
  label: str(r.label),
  speech_text: strOrNull(r.speech_text),
  image_source: str(r.image_source) as RemoteSymbol['image_source'],
  image_ref: imageRef,
  image_fit: strOrNull(r.image_fit) as RemoteSymbol['image_fit'],
  action: str(r.action) as RemoteSymbol['action'],
  target_board_id: strOrNull(r.target_board_id),
  target_url: strOrNull(r.target_url),
  position: num(r.position),
  background_color: strOrNull(r.background_color),
  created_at: num(r.created_at),
  updated_at: num(r.updated_at),
  deleted_at: numOrNull(r.deleted_at),
});

export const tapToRemote = (t: TapEvent): RemoteTap => ({
  id: t.id,
  person_id: t.userId,
  symbol_id: t.symbolId,
  board_id: t.boardId,
  spoken_text: t.spokenText,
  action: t.action,
  occurred_at: t.occurredAt,
  device_id: t.deviceId,
});

/** Photos (camera or library) are files that sync through storage; pictograms are just ids. */
export const isPhoto = (imageSource: Cell) => imageSource === 'camera' || imageSource === 'library';
