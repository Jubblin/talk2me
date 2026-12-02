/**
 * Board grid sizing. Pure so it can be tested and shared by the board screen
 * and the carer's preview.
 *
 * A carer picks, per board:
 * - columns: pictures per row (1 to 12)
 * - rows: how many rows to fit on one screen, or null to scroll with square tiles
 * - spacing: the gap between tiles (wider gaps mean fewer mis-presses)
 *
 * The device decides the pixels. On a screen too small for the choice
 * (a low-end Android phone with an 8-column board, say), columns and rows
 * are reduced until every tile is at least MIN_TILE, so a tile is never too
 * small to press. Pictures that do not fit on screen scroll.
 */
import type { TileSpacing } from '../data/models';
import { minTarget } from './theme';

export const MAX_COLUMNS = 12;
export const MAX_ROWS = 12;

/**
 * Smallest tile we will draw, in points: the app's minimum touch target
 * (WCAG 2.2 asks for 44; AAC users often need more). It also leaves room
 * for a readable word under the picture.
 */
export const MIN_TILE = minTarget;

export const SPACING_PX: Record<TileSpacing, number> = { small: 4, medium: 8, large: 16 };

export const isSpacing = (v: unknown): v is TileSpacing =>
  v === 'small' || v === 'medium' || v === 'large';

export const clampColumns = (n: number) =>
  Math.min(MAX_COLUMNS, Math.max(1, Math.round(Number(n) || 1)));

/** Null, zero or nonsense means "scroll" (null). */
export const clampRows = (n: number | null | undefined): number | null => {
  if (n == null || !Number.isFinite(n) || n < 1) return null;
  return Math.min(MAX_ROWS, Math.round(n));
};

export interface GridInput {
  /** Space for the grid, in points. */
  width: number;
  height: number;
  columns: number;
  rows: number | null;
  spacing: TileSpacing;
}

export interface GridLayout {
  /** Columns actually drawn (may be fewer than asked on a small screen). */
  columns: number;
  /** Rows that fit on one screen, or null when the board scrolls freely. */
  rows: number | null;
  gap: number;
  tileWidth: number;
  tileHeight: number;
  /** True when the screen was too small for the carer's choice. */
  reduced: boolean;
}

const fit = (space: number, count: number, gap: number) =>
  Math.floor((space - gap * (count + 1)) / count);

export function gridLayout({ width, height, columns, rows, spacing }: GridInput): GridLayout {
  const gap = SPACING_PX[spacing] ?? SPACING_PX.medium;
  const wantCols = clampColumns(columns);
  const wantRows = clampRows(rows);

  let cols = wantCols;
  while (cols > 1 && fit(width, cols, gap) < MIN_TILE) cols--;
  const tileWidth = Math.max(0, fit(width, cols, gap));

  if (wantRows === null) {
    return {
      columns: cols,
      rows: null,
      gap,
      tileWidth,
      tileHeight: tileWidth,
      reduced: cols < wantCols,
    };
  }

  let r = wantRows;
  while (r > 1 && fit(height, r, gap) < MIN_TILE) r--;
  const tileHeight = Math.max(0, fit(height, r, gap));
  return {
    columns: cols,
    rows: r,
    gap,
    tileWidth,
    tileHeight,
    reduced: cols < wantCols || r < wantRows,
  };
}

/** Ready-made layouts for the carer, largest first. */
export interface GridPreset {
  name: string;
  description: string;
  columns: number;
  rows: number | null;
  spacing: TileSpacing;
}

export const GRID_PRESETS: GridPreset[] = [
  {
    name: 'Extra large',
    description: '2 × 2 with wide gaps, for limited hand control',
    columns: 2,
    rows: 2,
    spacing: 'large',
  },
  {
    name: 'Large',
    description: '3 × 3 with wide gaps',
    columns: 3,
    rows: 3,
    spacing: 'large',
  },
  { name: 'Medium', description: '4 across, scrolls', columns: 4, rows: null, spacing: 'medium' },
  {
    name: 'Small',
    description: '6 × 5 on one screen, for more words',
    columns: 6,
    rows: 5,
    spacing: 'small',
  },
];

export const presetFor = (b: { columns: number; rows: number | null; spacing: TileSpacing }) =>
  GRID_PRESETS.find(
    (p) => p.columns === b.columns && p.rows === b.rows && p.spacing === b.spacing,
  ) ?? null;

/** "4 across, scrolls" or "3 × 3". */
export const describeGrid = (b: { columns: number; rows: number | null }) =>
  b.rows ? `${b.columns} × ${b.rows} on one screen` : `${b.columns} across, scrolls`;
