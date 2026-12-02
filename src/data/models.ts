/** Domain types for the local, offline-first store. Timestamps are ms since epoch. */

export interface SyncFields {
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  /** True when changed on this device and not yet pushed to the server. */
  dirty: boolean;
  serverVersion: number | null;
}

export type UserRole = 'communicator' | 'carer';

export interface User extends SyncFields {
  id: string;
  displayName: string;
  role: UserRole;
  homeBoardId: string | null;
  settings: Record<string, unknown>;
}

export interface Board extends SyncFields {
  id: string;
  ownerUserId: string;
  name: string;
  columns: number;
  /** Rows to fit on one screen; null scrolls with square tiles. */
  rows: number | null;
  spacing: TileSpacing;
  sortOrder: number;
}

export type TileSpacing = 'small' | 'medium' | 'large';

export type ImageSource = 'none' | 'arasaac' | 'camera' | 'library';
/** cover fills the tile (cropping the edges); contain shows the whole picture. */
export type ImageFit = 'contain' | 'cover';
export type SymbolAction = 'speak' | 'navigate' | 'open_url';

export interface BoardSymbol extends SyncFields {
  id: string;
  boardId: string;
  label: string;
  /** Text to speak; falls back to the label when null. */
  speechText: string | null;
  imageSource: ImageSource;
  /** ARASAAC pictogram id, or a local file URI for camera/library images. */
  imageRef: string | null;
  /** Null is automatic: photos fill the tile, symbols show whole. */
  imageFit: ImageFit | null;
  action: SymbolAction;
  targetBoardId: string | null;
  targetUrl: string | null;
  position: number;
  backgroundColor: string | null;
}

export interface TapEvent {
  id: string;
  userId: string;
  symbolId: string;
  boardId: string;
  spokenText: string;
  action: SymbolAction;
  occurredAt: number;
  deviceId: string;
  syncedAt: number | null;
}
